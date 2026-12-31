package org.unibrowser.download

import org.unibrowser.model.EngineId
import org.unibrowser.model.MediaCandidate
import org.unibrowser.model.MediaKind

/** Decides which engine handles a URL. Same rules as desktop/src/main/downloads.js. */
object DownloadRouter {
    private val torrentUrl = Regex("^magnet:|\\.torrent(\\?|#|$)", RegexOption.IGNORE_CASE)

    fun forUrl(url: String): EngineId = if (torrentUrl.containsMatchIn(url)) EngineId.Torrent else EngineId.Http

    fun forCandidate(c: MediaCandidate): EngineId = when (c.kind) {
        MediaKind.Hls, MediaKind.Dash -> EngineId.Ytdlp
        else -> forUrl(c.url)
    }

    /** A page URL (YouTube, TikTok, ...) always goes to the extractor. */
    fun forPage(): EngineId = EngineId.Ytdlp
}
