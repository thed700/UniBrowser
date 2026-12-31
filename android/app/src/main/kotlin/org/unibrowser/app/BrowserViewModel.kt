package org.unibrowser.app

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import org.unibrowser.browser.BrowserEngine
import org.unibrowser.download.DownloadRouter
import org.unibrowser.download.NewDownload
import org.unibrowser.model.AudioFormat
import org.unibrowser.model.DownloadOptions
import org.unibrowser.model.MediaCandidate

class BrowserViewModel(private val container: AppContainer) : ViewModel() {
    val browser: BrowserEngine get() = container.browser
    val queue get() = container.queue
    val gecko get() = container.gecko

    private val _candidates = MutableStateFlow<List<MediaCandidate>>(emptyList())
    /** Streams detected for the page currently shown. */
    val candidates: StateFlow<List<MediaCandidate>> = _candidates.asStateFlow()

    init {
        if (browser.tabs.value.isEmpty()) browser.openTab("https://duckduckgo.com")
        viewModelScope.launch {
            browser.mediaCandidates.collect { c ->
                _candidates.update { list -> if (list.any { it.url == c.url }) list else list + c }
            }
        }
        viewModelScope.launch {
            browser.downloadRequests.collect { r ->
                queue.enqueue(NewDownload(url = r.url, engine = DownloadRouter.forUrl(r.url), pageUrl = r.pageUrl, headers = r.headers.ifEmpty { null }))
            }
        }
        // New page in the active tab => forget old candidates.
        viewModelScope.launch {
            browser.activeTabId
                .flatMapLatest { id -> browser.tabs.map { tabs -> tabs.firstOrNull { it.id == id }?.url } }
                .distinctUntilChanged()
                .collect { _candidates.value = emptyList() }
        }
    }

    fun openExternal(url: String) { browser.openTab(url) }

    fun download(c: MediaCandidate) {
        queue.enqueue(NewDownload(url = c.url, engine = DownloadRouter.forCandidate(c), pageUrl = c.pageUrl, headers = c.headers, title = c.title))
    }

    /** yt-dlp on the current page URL (YouTube, TikTok, X, ...). */
    fun downloadPage(url: String, title: String?, audioOnly: Boolean) {
        queue.enqueue(
            NewDownload(
                url = url, engine = DownloadRouter.forPage(), pageUrl = url, title = title,
                options = DownloadOptions(audioOnly = audioOnly, audioFormat = if (audioOnly) AudioFormat.Mp3 else null),
            ),
        )
    }

    companion object {
        val Factory: ViewModelProvider.Factory = viewModelFactory {
            initializer {
                val app = this[ViewModelProvider.AndroidViewModelFactory.APPLICATION_KEY] as UniBrowserApp
                BrowserViewModel(app.container)
            }
        }
    }
}
