package org.unibrowser.browser

import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import org.unibrowser.model.MediaCandidate

data class TabState(
    val id: String,
    val url: String = "",
    val title: String = "New tab",
    val loading: Boolean = false,
    val canGoBack: Boolean = false,
    val canGoForward: Boolean = false,
)

/** A file/magnet the browser could not render and hands to the download manager. */
data class DownloadRequest(
    val url: String,
    val pageUrl: String? = null,
    val mime: String? = null,
    val headers: Map<String, String> = emptyMap(),
)

/**
 * Engine-agnostic browser surface. The app depends on this interface only;
 * :browser-gecko is the first implementation (a WebView fallback could be another).
 */
interface BrowserEngine {
    val tabs: StateFlow<List<TabState>>
    val activeTabId: StateFlow<String?>

    /** Streams detected by the sniffer, as they are seen. */
    val mediaCandidates: SharedFlow<MediaCandidate>

    /** Downloads started by the page (file responses, magnet: links). */
    val downloadRequests: SharedFlow<DownloadRequest>

    fun openTab(url: String? = null, activate: Boolean = true): String
    fun closeTab(id: String)
    fun activate(id: String)
    fun load(id: String, input: String)
    fun goBack(id: String)
    fun goForward(id: String)
    fun reload(id: String)
}
