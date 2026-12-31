package org.unibrowser.download

import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.unibrowser.model.DownloadState
import org.unibrowser.model.DownloadTask
import org.unibrowser.model.EngineId
import org.unibrowser.model.MediaCandidate
import org.unibrowser.model.MediaKind
import org.unibrowser.model.CandidateSource

private class FakeEngine(val stepDelay: Long = 30, val fail: Boolean = false) : DownloadEngine {
    override val id = EngineId.Http
    val running = AtomicInteger()
    val maxRunning = AtomicInteger()
    override fun start(task: DownloadTask): Flow<DownloadUpdate> = flow {
        val n = running.incrementAndGet()
        maxRunning.updateAndGet { maxOf(it, n) }
        try {
            if (fail) error("boom")
            repeat(3) { i -> emit(DownloadUpdate.Progress((i + 1) * 100L, 300)); delay(stepDelay) }
            emit(DownloadUpdate.Completed("/tmp/${task.id}"))
        } finally { running.decrementAndGet() }
    }
}

class DownloadQueueTest {
    private fun queue(scope: CoroutineScope, engine: DownloadEngine, max: Int = 3) =
        DownloadQueue(scope, mapOf(EngineId.Http to lazy { engine }), max)

    private suspend fun DownloadQueue.await(id: String, state: DownloadState) =
        withTimeout(5_000) { tasks.first { l -> l.firstOrNull { it.id == id }?.state == state } }

    @Test fun completes() = runBlocking {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
        val q = queue(scope, FakeEngine())
        val id = q.enqueue(NewDownload("https://x/a.mp4"))
        q.await(id, DownloadState.Completed)
        assertTrue(q.tasks.value.single().destination!!.startsWith("/tmp/"))
        scope.cancel()
    }

    @Test fun respectsConcurrencyLimit() = runBlocking {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
        val engine = FakeEngine(stepDelay = 60)
        val q = queue(scope, engine, max = 2)
        val ids = (1..5).map { q.enqueue(NewDownload("https://x/$it.mp4")) }
        ids.forEach { q.await(it, DownloadState.Completed) }
        assertEquals(2, engine.maxRunning.get())
        scope.cancel()
    }

    @Test fun failureIsRecorded() = runBlocking {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
        val q = queue(scope, FakeEngine(fail = true))
        val id = q.enqueue(NewDownload("https://x/a.mp4"))
        q.await(id, DownloadState.Failed)
        assertEquals("boom", q.tasks.value.single().error)
        scope.cancel()
    }

    @Test fun pauseAndResume() = runBlocking {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
        val q = queue(scope, FakeEngine(stepDelay = 200))
        val id = q.enqueue(NewDownload("https://x/a.mp4"))
        q.await(id, DownloadState.Downloading)
        q.pause(id)
        q.await(id, DownloadState.Paused)
        q.resume(id)
        q.await(id, DownloadState.Completed)
        scope.cancel()
    }

    @Test fun routerPicksEngines() {
        assertEquals(EngineId.Torrent, DownloadRouter.forUrl("magnet:?xt=urn:btih:abc"))
        assertEquals(EngineId.Torrent, DownloadRouter.forUrl("https://x/y.torrent"))
        assertEquals(EngineId.Http, DownloadRouter.forUrl("https://x/y.zip"))
        fun c(kind: MediaKind) = MediaCandidate("1", "https://x/y", "https://x", kind, CandidateSource.Network, 0)
        assertEquals(EngineId.Ytdlp, DownloadRouter.forCandidate(c(MediaKind.Hls)))
        assertEquals(EngineId.Http, DownloadRouter.forCandidate(c(MediaKind.Video)))
        assertEquals(EngineId.Ytdlp, DownloadRouter.forPage())
    }
}
