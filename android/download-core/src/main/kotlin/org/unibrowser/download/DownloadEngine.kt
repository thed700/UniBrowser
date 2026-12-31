package org.unibrowser.download

import kotlinx.coroutines.flow.Flow
import org.unibrowser.model.DownloadTask
import org.unibrowser.model.EngineId

sealed interface DownloadUpdate {
    data class Progress(val bytesDone: Long, val bytesTotal: Long?, val speedBps: Long = 0) : DownloadUpdate
    data class Title(val title: String) : DownloadUpdate
    data class Completed(val path: String) : DownloadUpdate
}

/**
 * One backend (OkHttp, libtorrent, yt-dlp...). Collecting the returned flow runs the download;
 * cancelling the collector pauses it, so engines must be able to resume from partial state.
 * Failures are thrown as exceptions.
 */
interface DownloadEngine {
    val id: EngineId
    fun start(task: DownloadTask): Flow<DownloadUpdate>

    /** Called when a task is canceled (not paused): delete partial data. */
    suspend fun cleanup(task: DownloadTask) {}
}
