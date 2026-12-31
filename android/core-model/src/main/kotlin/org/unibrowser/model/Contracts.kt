package org.unibrowser.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// Mirrors /shared/schemas/*.schema.json. ContractFixturesTest keeps both sides honest.

@Serializable
enum class EngineId {
    @SerialName("http") Http,
    @SerialName("torrent") Torrent,
    @SerialName("ytdlp") Ytdlp,
}

@Serializable
enum class DownloadState {
    @SerialName("queued") Queued,
    @SerialName("downloading") Downloading,
    @SerialName("paused") Paused,
    @SerialName("completed") Completed,
    @SerialName("failed") Failed,
    @SerialName("canceled") Canceled,
}

@Serializable
enum class MediaKind {
    @SerialName("video") Video,
    @SerialName("audio") Audio,
    @SerialName("hls") Hls,
    @SerialName("dash") Dash,
    @SerialName("other") Other,
}

@Serializable
enum class CandidateSource {
    @SerialName("network") Network,
    @SerialName("dom") Dom,
    @SerialName("extractor") Extractor,
}

@Serializable
enum class AudioFormat {
    @SerialName("mp3") Mp3,
    @SerialName("m4a") M4a,
}

@Serializable
data class MediaCandidate(
    val id: String,
    val url: String,
    val pageUrl: String,
    val kind: MediaKind,
    val source: CandidateSource,
    val detectedAt: Long,
    val mime: String? = null,
    val sizeBytes: Long? = null,
    val title: String? = null,
    val headers: Map<String, String>? = null,
)

@Serializable
data class DownloadSource(
    val url: String,
    val pageUrl: String? = null,
    val headers: Map<String, String>? = null,
)

@Serializable
data class DownloadProgress(
    val bytesDone: Long = 0,
    val bytesTotal: Long? = null,
    val speedBps: Long = 0,
)

@Serializable
data class DownloadOptions(
    val format: String? = null,
    val audioOnly: Boolean? = null,
    val audioFormat: AudioFormat? = null,
)

@Serializable
data class DownloadTask(
    val id: String,
    val engine: EngineId,
    val state: DownloadState,
    val source: DownloadSource,
    val createdAt: Long,
    val title: String? = null,
    val progress: DownloadProgress = DownloadProgress(),
    val destination: String? = null,
    val error: String? = null,
    val updatedAt: Long? = null,
    val options: DownloadOptions? = null,
)
