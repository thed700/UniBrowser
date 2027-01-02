package org.unibrowser.download.torrent

import com.frostwire.jlibtorrent.SessionManager
import com.frostwire.jlibtorrent.TorrentHandle
import com.frostwire.jlibtorrent.TorrentInfo
import java.io.File
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.channelFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext
import org.unibrowser.download.DownloadEngine
import org.unibrowser.download.DownloadUpdate
import org.unibrowser.model.DownloadTask
import org.unibrowser.model.EngineId

/**
 * Magnet links and .torrent URLs via jlibtorrent. The libtorrent session is created lazily on first use,
 * so browsing never pays for it. Pausing removes the torrent from the session but keeps files; resuming
 * re-adds it and libtorrent re-checks what is on disk.
 *
 * NOTE: jlibtorrent's API shifts between releases (fetchMagnet / infoHash signatures). If a call below
 * does not compile after a version bump, check the jlibtorrent changelog.
 */
class TorrentDownloadEngine(private val saveDir: File) : DownloadEngine {
    override val id = EngineId.Torrent

    private val session: SessionManager by lazy { SessionManager().also { it.start() } }

    override fun start(task: DownloadTask): Flow<DownloadUpdate> = channelFlow {
        saveDir.mkdirs()
        val url = task.source.url
        val data: ByteArray = withContext(Dispatchers.IO) {
            if (url.startsWith("magnet:", ignoreCase = true)) {
                // DHT needs a few seconds to bootstrap after start(), so the first attempts may return null.
                var meta: ByteArray? = null
                repeat(3) { if (meta == null) meta = session.fetchMagnet(url, 30, saveDir) }
                meta ?: error("Could not fetch torrent metadata (no peers or DHT not ready)")
            } else {
                URL(url).openStream().use { it.readBytes() }
            }
        }
        val info = TorrentInfo.bdecode(data)
        send(DownloadUpdate.Title(info.name()))
        session.download(info, saveDir)
        val handle: TorrentHandle = session.find(info.infoHash()) ?: error("Torrent was not added to the session")
        try {
            while (isActive) {
                val st = handle.status()
                send(DownloadUpdate.Progress(st.totalDone(), st.totalWanted(), st.downloadRate().toLong()))
                if (st.isFinished) {
                    send(DownloadUpdate.Completed(File(saveDir, info.name()).absolutePath))
                    return@channelFlow
                }
                delay(1000)
            }
        } finally {
            withContext(NonCancellable) { runCatching { session.remove(handle) } }
        }
    }
}
