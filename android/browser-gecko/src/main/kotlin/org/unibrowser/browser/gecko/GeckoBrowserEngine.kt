package org.unibrowser.browser.gecko

import android.content.Context
import android.util.Log
import java.util.UUID
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import org.json.JSONObject
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.ContentBlocking
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.GeckoRuntimeSettings
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoView
import org.mozilla.geckoview.WebExtension
import org.mozilla.geckoview.WebResponse
import org.unibrowser.browser.BrowserEngine
import org.unibrowser.browser.DownloadRequest
import org.unibrowser.browser.TabState
import org.unibrowser.browser.UrlInput
import org.unibrowser.model.CandidateSource
import org.unibrowser.model.MediaCandidate
import org.unibrowser.model.MediaKind

/**
 * GeckoView-backed BrowserEngine.
 *
 * GeckoView's delegate signatures change between major versions; this file targets the version in
 * gradle/libs.versions.toml. If a delegate override stops compiling after a bump, compare with the
 * GeckoView changelog (https://firefox-source-docs.mozilla.org/mobile/android/geckoview/).
 */
class GeckoBrowserEngine(context: Context) : BrowserEngine {
    private val runtime: GeckoRuntime = GeckoRuntime.create(
        context.applicationContext,
        GeckoRuntimeSettings.Builder()
            .remoteDebuggingEnabled(false)
            .contentBlocking(
                ContentBlocking.Settings.Builder()
                    .antiTracking(ContentBlocking.AntiTracking.STRICT)
                    .safeBrowsing(ContentBlocking.SafeBrowsing.NONE) // Google Safe Browsing = third-party requests
                    .cookieBehavior(ContentBlocking.CookieBehavior.ACCEPT_NON_TRACKERS)
                    .build(),
            )
            .build(),
    )

    private class Tab(val id: String, val session: GeckoSession, val opened: Boolean)

    private val sessions = LinkedHashMap<String, Tab>()
    private val _tabs = MutableStateFlow<List<TabState>>(emptyList())
    private val _active = MutableStateFlow<String?>(null)
    private val _media = MutableSharedFlow<MediaCandidate>(extraBufferCapacity = 64, onBufferOverflow = BufferOverflow.DROP_OLDEST)
    private val _downloads = MutableSharedFlow<DownloadRequest>(extraBufferCapacity = 16, onBufferOverflow = BufferOverflow.DROP_OLDEST)

    override val tabs: StateFlow<List<TabState>> = _tabs.asStateFlow()
    override val activeTabId: StateFlow<String?> = _active.asStateFlow()
    override val mediaCandidates: SharedFlow<MediaCandidate> = _media
    override val downloadRequests: SharedFlow<DownloadRequest> = _downloads

    init { installSniffer() }

    // ---- BrowserEngine ----

    override fun openTab(url: String?, activate: Boolean): String {
        val tab = createTab(openNow = true)
        if (activate) _active.value = tab.id
        if (url != null) tab.session.loadUri(UrlInput.normalize(url))
        return tab.id
    }

    override fun closeTab(id: String) {
        val tab = sessions.remove(id) ?: return
        tab.session.close()
        _tabs.update { l -> l.filterNot { it.id == id } }
        if (_active.value == id) _active.value = sessions.keys.lastOrNull()
    }

    override fun activate(id: String) { if (sessions.containsKey(id)) _active.value = id }
    override fun load(id: String, input: String) { sessions[id]?.session?.loadUri(UrlInput.normalize(input)) }
    override fun goBack(id: String) { sessions[id]?.session?.goBack() }
    override fun goForward(id: String) { sessions[id]?.session?.goForward() }
    override fun reload(id: String) { sessions[id]?.session?.reload() }

    // ---- UI binding (used by :app) ----

    fun createView(context: Context): GeckoView = GeckoView(context)

    /** Shows the given tab in [view]. */
    fun attach(view: GeckoView, tabId: String) {
        val tab = sessions[tabId] ?: return
        if (view.session !== tab.session) view.setSession(tab.session)
    }

    // ---- internals ----

    private fun createTab(openNow: Boolean): Tab {
        val id = UUID.randomUUID().toString()
        val session = GeckoSession()
        val tab = Tab(id, session, openNow)
        sessions[id] = tab
        _tabs.update { it + TabState(id) }
        wire(tab)
        if (openNow) session.open(runtime)
        return tab
    }

    private fun updateTab(id: String, f: (TabState) -> TabState) =
        _tabs.update { l -> l.map { if (it.id == id) f(it) else it } }

    private fun wire(tab: Tab) {
        val id = tab.id
        tab.session.contentDelegate = object : GeckoSession.ContentDelegate {
            override fun onTitleChange(session: GeckoSession, title: String?) = updateTab(id) { it.copy(title = title ?: it.url) }
            override fun onExternalResponse(session: GeckoSession, response: WebResponse) {
                _downloads.tryEmit(
                    DownloadRequest(
                        url = response.uri,
                        pageUrl = _tabs.value.firstOrNull { it.id == id }?.url,
                        mime = response.headers["Content-Type"],
                    ),
                )
            }
        }
        tab.session.navigationDelegate = object : GeckoSession.NavigationDelegate {
            override fun onLocationChange(
                session: GeckoSession,
                url: String?,
                perms: MutableList<GeckoSession.PermissionDelegate.ContentPermission>,
                hasUserGesture: Boolean,
            ) = updateTab(id) { it.copy(url = url.orEmpty()) }

            override fun onCanGoBack(session: GeckoSession, canGoBack: Boolean) = updateTab(id) { it.copy(canGoBack = canGoBack) }
            override fun onCanGoForward(session: GeckoSession, canGoForward: Boolean) = updateTab(id) { it.copy(canGoForward = canGoForward) }

            override fun onLoadRequest(session: GeckoSession, request: GeckoSession.NavigationDelegate.LoadRequest): GeckoResult<AllowOrDeny>? {
                if (request.uri.startsWith("magnet:", ignoreCase = true)) {
                    _downloads.tryEmit(DownloadRequest(url = request.uri, pageUrl = _tabs.value.firstOrNull { it.id == id }?.url))
                    return GeckoResult.fromValue(AllowOrDeny.DENY)
                }
                return null
            }

            // window.open / target=_blank. The returned session must NOT be opened by us: GeckoView opens it.
            override fun onNewSession(session: GeckoSession, uri: String): GeckoResult<GeckoSession>? {
                val t = createTab(openNow = false)
                _active.value = t.id
                return GeckoResult.fromValue(t.session)
            }
        }
        tab.session.progressDelegate = object : GeckoSession.ProgressDelegate {
            override fun onPageStart(session: GeckoSession, url: String) = updateTab(id) { it.copy(loading = true, url = url) }
            override fun onPageStop(session: GeckoSession, success: Boolean) = updateTab(id) { it.copy(loading = false) }
        }
    }

    /** Installs the bundled sniffer extension and listens for its native messages. */
    private fun installSniffer() {
        runtime.webExtensionController
            .ensureBuiltIn("resource://android/assets/sniffer/", "sniffer@unibrowser.org")
            .accept(
                { ext ->
                    ext?.setMessageDelegate(
                        object : WebExtension.MessageDelegate {
                            override fun onMessage(nativeApp: String, message: Any, sender: WebExtension.MessageSender): GeckoResult<Any>? {
                                (message as? JSONObject)?.let(::onSnifferMessage)
                                return null
                            }
                        },
                        "browser",
                    )
                },
                { err -> Log.e(TAG, "sniffer extension failed to install", err) },
            )
    }

    private fun onSnifferMessage(m: JSONObject) {
        if (m.optString("type") != "media") return
        val kind = when (m.optString("kind")) {
            "video" -> MediaKind.Video
            "audio" -> MediaKind.Audio
            "hls" -> MediaKind.Hls
            "dash" -> MediaKind.Dash
            else -> MediaKind.Other
        }
        val pageUrl = m.optString("pageUrl")
        val referer = pageUrl.ifEmpty { null }
        _media.tryEmit(
            MediaCandidate(
                id = UUID.randomUUID().toString(),
                url = m.getString("url"),
                pageUrl = pageUrl,
                kind = kind,
                source = CandidateSource.Network,
                detectedAt = m.optLong("detectedAt", System.currentTimeMillis()),
                mime = m.optString("mime").ifEmpty { null },
                sizeBytes = if (m.isNull("sizeBytes")) null else m.optLong("sizeBytes"),
                headers = referer?.let { mapOf("Referer" to it) },
            ),
        )
    }

    private companion object { const val TAG = "GeckoBrowserEngine" }
}
