package org.unibrowser.download

import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import org.unibrowser.model.DownloadOptions
import org.unibrowser.model.DownloadProgress
import org.unibrowser.model.DownloadSource
import org.unibrowser.model.DownloadState
import org.unibrowser.model.DownloadTask
import org.unibrowser.model.EngineId

data class NewDownload(
    val url: String,
    val engine: EngineId = DownloadRouter.forUrl(url),
    val pageUrl: String? = null,
    val headers: Map<String, String>? = null,
    val title: String? = null,
    val options: DownloadOptions? = null,
)

/**
 * In-memory queue with a concurrency limit. Engines are Lazy so heavy ones
 * (Python/yt-dlp, libtorrent) only load when a task for them first runs.
 */
class DownloadQueue(
    private val scope: CoroutineScope,
    private val engines: Map<EngineId, Lazy<DownloadEngine>>,
    private val maxConcurrent: Int = 3,
    private val now: () -> Long = System::currentTimeMillis,
) {
    private val lock = Any()
    private val jobs = HashMap<String, Job>()
    private val _tasks = MutableStateFlow<List<DownloadTask>>(emptyList())
    val tasks: StateFlow<List<DownloadTask>> = _tasks.asStateFlow()

    fun enqueue(request: NewDownload): String {
        val t = now()
        val task = DownloadTask(
            id = UUID.randomUUID().toString(),
            engine = request.engine,
            state = DownloadState.Queued,
            source = DownloadSource(request.url, request.pageUrl, request.headers),
            title = request.title,
            createdAt = t,
            updatedAt = t,
            options = request.options,
        )
        _tasks.update { it + task }
        schedule()
        return task.id
    }

    fun pause(id: String) {
        synchronized(lock) {
            val state = find(id)?.state
            if (state != DownloadState.Downloading && state != DownloadState.Queued) return
            mutate(id) { it.copy(state = DownloadState.Paused) }
            jobs.remove(id)?.cancel()
        }
        schedule()
    }

    fun resume(id: String) {
        synchronized(lock) {
            val state = find(id)?.state
            if (state != DownloadState.Paused && state != DownloadState.Failed) return
            mutate(id) { it.copy(state = DownloadState.Queued, error = null) }
        }
        schedule()
    }

    fun cancel(id: String) {
        val task = synchronized(lock) {
            val t = find(id)
            if (t != null && t.state != DownloadState.Completed) {
                mutate(id) { it.copy(state = DownloadState.Canceled) }
                jobs.remove(id)?.cancel()
                t
            } else {
                null
            }
        } ?: return
        scope.launch { runCatching { engines.getValue(task.engine).value.cleanup(task) } }
        schedule()
    }

    fun remove(id: String) {
        cancel(id)
        _tasks.update { list -> list.filterNot { it.id == id } }
    }

    private fun find(id: String) = _tasks.value.firstOrNull { it.id == id }

    private fun mutate(id: String, f: (DownloadTask) -> DownloadTask) {
        _tasks.update { list -> list.map { if (it.id == id) f(it).copy(updatedAt = now()) else it } }
    }

    private fun schedule() {
        val toStart = synchronized(lock) {
            val free = maxConcurrent - jobs.size
            if (free <= 0) return
            _tasks.value
                .filter { it.state == DownloadState.Queued && it.id !in jobs }
                .sortedBy { it.createdAt }
                .take(free)
                .also { picked ->
                    picked.forEach { t ->
                        mutate(t.id) { it.copy(state = DownloadState.Downloading) }
                        jobs[t.id] = scope.launch(start = kotlinx.coroutines.CoroutineStart.LAZY) { run(t) }
                    }
                }
        }
        toStart.forEach { synchronized(lock) { jobs[it.id] }?.start() }
    }

    private suspend fun run(task: DownloadTask) {
        val self = currentCoroutineContext()[Job]
        try {
            val engine = engines.getValue(task.engine).value
            engine.start(task).collect { update ->
                when (update) {
                    is DownloadUpdate.Progress -> mutate(task.id) {
                        it.copy(progress = DownloadProgress(update.bytesDone, update.bytesTotal, update.speedBps))
                    }
                    is DownloadUpdate.Title -> mutate(task.id) { it.copy(title = update.title) }
                    is DownloadUpdate.Completed -> mutate(task.id) {
                        it.copy(
                            state = DownloadState.Completed,
                            destination = update.path,
                            progress = it.progress.copy(bytesTotal = it.progress.bytesTotal ?: it.progress.bytesDone, speedBps = 0),
                        )
                    }
                }
            }
            // An engine whose flow ends without Completed is treated as done.
            mutate(task.id) { if (it.state == DownloadState.Downloading) it.copy(state = DownloadState.Completed) else it }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            mutate(task.id) { it.copy(state = DownloadState.Failed, error = e.message ?: e.javaClass.simpleName) }
        } finally {
            synchronized(lock) { if (jobs[task.id] === self) jobs.remove(task.id) }
            schedule()
        }
    }
}
