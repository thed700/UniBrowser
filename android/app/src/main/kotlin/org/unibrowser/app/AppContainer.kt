package org.unibrowser.app

import android.content.Intent
import android.os.Environment
import androidx.core.content.ContextCompat
import java.io.File
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import org.unibrowser.browser.BrowserEngine
import org.unibrowser.browser.gecko.GeckoBrowserEngine
import org.unibrowser.download.DownloadQueue
import org.unibrowser.download.http.HttpDownloadEngine
import org.unibrowser.download.torrent.TorrentDownloadEngine
import org.unibrowser.download.ytdlp.YtDlpDownloadEngine
import org.unibrowser.model.DownloadState
import org.unibrowser.model.EngineId

/** Manual DI. Everything heavy is `lazy`, so browsing never pays for download engines. */
class AppContainer(private val app: UniBrowserApp) {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    /** App-specific storage needs no permission. TODO(M2): let the user pick a folder (SAF) / MediaStore. */
    val downloadDir: File by lazy {
        File(app.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: app.filesDir, "UniBrowser").apply { mkdirs() }
    }

    val browser: BrowserEngine by lazy { GeckoBrowserEngine(app) }
    val gecko: GeckoBrowserEngine get() = browser as GeckoBrowserEngine

    val queue: DownloadQueue by lazy {
        DownloadQueue(
            scope = scope,
            engines = mapOf(
                EngineId.Http to lazy { HttpDownloadEngine(OkHttpClient(), downloadDir) },
                EngineId.Torrent to lazy { TorrentDownloadEngine(downloadDir) },
                EngineId.Ytdlp to lazy { YtDlpDownloadEngine(app, downloadDir) },
            ),
        ).also { keepProcessAliveWhileDownloading(it) }
    }

    private fun keepProcessAliveWhileDownloading(q: DownloadQueue) {
        scope.launch {
            q.tasks
                .map { list -> list.count { it.state == DownloadState.Downloading || it.state == DownloadState.Queued } }
                .distinctUntilChanged()
                .collect { active ->
                    if (active > 0) ContextCompat.startForegroundService(app, Intent(app, DownloadService::class.java))
                }
        }
    }
}
