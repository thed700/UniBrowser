package org.unibrowser.download.http

import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.util.concurrent.atomic.AtomicLong
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.channelFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import org.unibrowser.download.DownloadEngine
import org.unibrowser.download.DownloadUpdate
import org.unibrowser.model.DownloadTask
import org.unibrowser.model.EngineId

/**
 * Multi-segment HTTP(S) downloader with resume.
 * State lives next to the data: <taskId>.part (data) and <taskId>.part.json (segment offsets).
 */
class HttpDownloadEngine(
    private val client: OkHttpClient,
    private val dir: File,
    private val segmentCount: Int = 4,
) : DownloadEngine {
    override val id = EngineId.Http

    @Serializable private data class Seg(val start: Long, val end: Long, var done: Long = 0)
    @Serializable private data class State(val url: String, val total: Long, val name: String, val segs: List<Seg>)

    private class Probe(val total: Long, val ranges: Boolean, val name: String)

    private val json = Json { ignoreUnknownKeys = true }

    override fun start(task: DownloadTask): Flow<DownloadUpdate> = channelFlow {
        dir.mkdirs()
        val part = File(dir, "${task.id}.part")
        val stateFile = File(dir, "${task.id}.part.json")
        val url = task.source.url
        val headers = task.source.headers.orEmpty()

        var state = stateFile.takeIf { it.exists() && part.exists() }
            ?.let { runCatching { json.decodeFromString<State>(it.readText()) }.getOrNull() }
            ?.takeIf { it.url == url }
        if (state == null) {
            val p = withContext(Dispatchers.IO) { probe(url, headers, task.title) }
            part.delete()
            val n = if (p.ranges && p.total > 0) segmentCount.coerceIn(1, 16) else 1
            val total = if (p.total > 0) p.total else -1L
            val segs = if (n == 1) listOf(Seg(0, if (total > 0) total - 1 else Long.MAX_VALUE))
            else {
                val size = (total + n - 1) / n
                (0 until n).map { i -> Seg(i * size, minOf(total - 1, (i + 1) * size - 1)) }
            }
            state = State(url, total, p.name, segs)
            send(DownloadUpdate.Title(p.name))
        }
        val st = state!!
        val resumable = st.segs.size > 1 || st.total > 0
        if (!resumable) { part.delete(); st.segs.forEach { it.done = 0 } }

        val downloaded = AtomicLong(st.segs.sumOf { it.done })
        val raf = RandomAccessFile(part, "rw")
        var finished = false
        try {
            coroutineScope {
                val reporter = launch {
                    var last = downloaded.get(); var lastT = System.nanoTime()
                    while (isActive) {
                        delay(500)
                        val cur = downloaded.get(); val t = System.nanoTime()
                        val speed = ((cur - last) * 1_000_000_000L / (t - lastT).coerceAtLeast(1)).coerceAtLeast(0)
                        last = cur; lastT = t
                        send(DownloadUpdate.Progress(cur, st.total.takeIf { it > 0 }, speed))
                        saveState(stateFile, st)
                    }
                }
                st.segs.map { seg -> async(Dispatchers.IO) { runSegment(url, headers, seg, raf, downloaded, st.segs.size == 1) } }.awaitAll()
                reporter.cancel()
            }
            send(DownloadUpdate.Progress(downloaded.get(), downloaded.get(), 0))
            raf.close()
            val target = FileNames.unique(dir, st.name)
            if (!part.renameTo(target)) part.copyTo(target, overwrite = true).also { part.delete() }
            stateFile.delete()
            finished = true
            send(DownloadUpdate.Completed(target.absolutePath))
        } finally {
            withContext(NonCancellable) { runCatching { raf.close() }; if (!finished) saveState(stateFile, st) }
        }
    }

    override suspend fun cleanup(task: DownloadTask) {
        File(dir, "${task.id}.part").delete()
        File(dir, "${task.id}.part.json").delete()
    }

    private fun saveState(f: File, s: State) {
        runCatching { f.writeText(json.encodeToString(State.serializer(), s)) }
    }

    private fun Request.Builder.applyHeaders(h: Map<String, String>) = apply { h.forEach { (k, v) -> header(k, v) } }

    private fun probe(url: String, headers: Map<String, String>, title: String?): Probe {
        val req = Request.Builder().url(url).applyHeaders(headers).header("Range", "bytes=0-0").build()
        return client.newCall(req).execute().use { r ->
            if (!r.isSuccessful) throw IOException("HTTP ${r.code}")
            val range = r.header("Content-Range")                       // bytes 0-0/12345
            val partial = r.code == 206 && range != null
            val total = if (partial) range?.substringAfter('/')?.toLongOrNull() ?: -1L else r.header("Content-Length")?.toLongOrNull() ?: -1L
            Probe(total, partial, FileNames.choose(r.header("Content-Disposition"), r.request.url.toString(), title))
        }
    }

    private suspend fun runSegment(
        url: String, headers: Map<String, String>, seg: Seg, raf: RandomAccessFile, downloaded: AtomicLong, single: Boolean,
    ) {
        if (seg.end != Long.MAX_VALUE && seg.done >= seg.end - seg.start + 1) return
        val b = Request.Builder().url(url).applyHeaders(headers)
        if (!single || seg.done > 0) b.header("Range", "bytes=${seg.start + seg.done}-${if (seg.end == Long.MAX_VALUE) "" else seg.end}")
        val call = client.newCall(b.build())
        val handle = currentCoroutineContext().job.invokeOnCompletion(onCancelling = true) { call.cancel() }
        try {
            call.execute().use { r: Response ->
                if (r.code != 206 && !(single && r.code == 200)) throw IOException("HTTP ${r.code}")
                val src = r.body.source()
                val buf = ByteArray(64 * 1024)
                val channel = raf.channel
                while (true) {
                    currentCoroutineContext().ensureActive()
                    val n = src.read(buf)
                    if (n < 0) break
                    var written = 0
                    val bb = ByteBuffer.wrap(buf, 0, n)
                    while (bb.hasRemaining()) written += channel.write(bb, seg.start + seg.done + written)
                    seg.done += n
                    downloaded.addAndGet(n.toLong())
                }
            }
        } catch (e: IOException) {
            if (!currentCoroutineContext().isActive) throw CancellationException("canceled", e)
            throw e
        } finally {
            handle.dispose()
        }
    }
}
