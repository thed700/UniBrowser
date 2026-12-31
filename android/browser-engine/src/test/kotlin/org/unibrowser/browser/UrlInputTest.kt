package org.unibrowser.browser

import kotlin.test.Test
import kotlin.test.assertEquals

class UrlInputTest {
    @Test fun keepsFullUrls() = assertEquals("https://a.com/x", UrlInput.normalize("https://a.com/x"))
    @Test fun addsScheme() = assertEquals("https://example.com/path", UrlInput.normalize("example.com/path"))
    @Test fun localhost() = assertEquals("https://localhost:3000", UrlInput.normalize("localhost:3000"))
    @Test fun magnetPassesThrough() = assertEquals("magnet:?xt=urn:btih:abc", UrlInput.normalize("magnet:?xt=urn:btih:abc"))
    @Test fun searches() = assertEquals("https://duckduckgo.com/?q=how%20to%20cook%20rice", UrlInput.normalize("how to cook rice"))
    @Test fun blank() = assertEquals("about:blank", UrlInput.normalize("   "))
}
