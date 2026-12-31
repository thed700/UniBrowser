package org.unibrowser.model

import java.io.File
import kotlin.test.Test
import kotlin.test.assertTrue
import kotlin.test.fail
import kotlinx.serialization.KSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.serializer

/** Decodes every shared fixture: *.valid* must decode, *.invalid* must be rejected. */
class ContractFixturesTest {
    private val json = Json { ignoreUnknownKeys = false }
    private val dir = File("../../shared/fixtures")

    private fun fixtures(prefix: String, kind: String): List<File> =
        dir.listFiles { f -> f.name.startsWith("$prefix.$kind") }?.sortedBy { it.name }.orEmpty()

    private fun <T> check(prefix: String, serializer: KSerializer<T>) {
        val valid = fixtures(prefix, "valid")
        val invalid = fixtures(prefix, "invalid")
        assertTrue(valid.isNotEmpty() && invalid.isNotEmpty(), "no fixtures for $prefix in ${dir.absolutePath}")
        valid.forEach { f ->
            runCatching { json.decodeFromString(serializer, f.readText()) }
                .onFailure { fail("${f.name} should decode: $it") }
        }
        invalid.forEach { f ->
            if (runCatching { json.decodeFromString(serializer, f.readText()) }.isSuccess) fail("${f.name} should be rejected")
        }
    }

    @Test fun downloadTask() = check("download-task", serializer<DownloadTask>())
    @Test fun mediaCandidate() = check("media-candidate", serializer<MediaCandidate>())
    @Test fun engineId() = check("engine-id", serializer<EngineId>())
}
