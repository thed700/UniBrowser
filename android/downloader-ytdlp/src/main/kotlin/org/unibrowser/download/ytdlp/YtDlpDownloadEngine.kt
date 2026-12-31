package org.unibrowser.download.ytdlp

import android.app.Application
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import java.io.File
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.channelFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.unibrowser.download.DownloadEngine
import org.unibrowser.download.DownloadUpdate
import org.unibrowser.model.AudioFormat
import org.unibrowser.model.DownloadTask
import org.unibrowser.model.EngineId

/**
 * yt-dlp + ffmpeg via youtubedl-android. Python/yt-dlp/ffmpeg are unpacked lazily on the first download,
 * not at app start. Progress is reported per-mille (bytesDone out of 1000) because the library exposes percent only.
 */
class YtDlpDownloadEngine(private val app: Application, private val dir: File) : DownloadEngine {
    override val id = EngineId.Ytdlp

    private val ready: Boolean by lazy {
        YoutubeDL.getInstance().init(app)
        FFmpeg.getInstance().init(app)
        true
    }

    /** Updates the bundled yt-dlp (extractors break often). Call occasionally, e.g. from settings. */
    suspend fun updateYtDlp() = withContext(Dispatchers.IO) {
        ready
        YoutubeDL.getInstance().updateYoutubeDL(app)
    }

    override fun start(task: DownloadTask): Flow<DownloadUpdate> = channelFlow {
        dir.mkdirs()
        withContext(Dispatchers.IO) { ready }
        val opts = task.options
        val req = YoutubeDLRequest(task.source.url).apply {
            addOption("--no-playlist")
            addOption("-o", File(dir, "%(title).180B [%(id)s].%(ext)s").absolutePath)
            if (opts?.audioOnly == true) {
                addOption("-x")
                addOption("--audio-format", if (opts.audioFormat == AudioFormat.M4a) "m4a" else "mp3")
                addOption("--audio-quality", "0")
            } else {
                addOption("-f", opts?.format ?: "bv*+ba/b")
                addOption("--merge-output-format", "mp4")
            }
            task.source.headers?.forEach { (k, v) -> addOption("--add-header", "$k:$v") }
        }

        var destination: String? = null
        val dest = listOf(
            Regex("^\\[download] Destination: (.+)$"),
            Regex("^\\[ExtractAudio] Destination: (.+)$"),
            Regex("^\\[Merger] Merging formats into \"(.+)\"$"),
        )
        val job = launch(Dispatchers.IO) {
            try {
                YoutubeDL.getInstance().execute(req, task.id) { percent, _, line ->
                    dest.firstNotNullOfOrNull { it.find(line)?.groupValues?.get(1) }?.let { destination = it }
                    if (percent >= 0) trySend(DownloadUpdate.Progress((percent * 10).toLong(), 1000))
                }
                trySend(DownloadUpdate.Completed(destination ?: dir.absolutePath))
                close()
            } catch (e: Exception) {
                if (isActive) close(e) else close()
            }
        }
        awaitClose {
            YoutubeDL.getInstance().destroyProcessById(task.id)
            job.cancel()
        }
    }
}
