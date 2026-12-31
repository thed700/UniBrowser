package org.unibrowser.browser

import java.net.URLEncoder

object UrlInput {
    private const val SEARCH = "https://duckduckgo.com/?q="
    private val scheme = Regex("^(https?:|magnet:|file:|about:)", RegexOption.IGNORE_CASE)
    private val domain = Regex("^[^\\s/]+\\.[^\\s/]{2,}(/\\S*)?$")
    private val localhost = Regex("^localhost(:\\d+)?(/\\S*)?$")

    /** Turns whatever the user typed in the address bar into a loadable URL. Mirrors desktop url-input.js. */
    fun normalize(input: String): String {
        val s = input.trim()
        return when {
            s.isEmpty() -> "about:blank"
            scheme.containsMatchIn(s) -> s
            domain.matches(s) || localhost.matches(s) -> "https://$s"
            else -> SEARCH + URLEncoder.encode(s, "UTF-8").replace("+", "%20")
        }
    }
}
