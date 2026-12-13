package expo.modules.bestotranslation

import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.StatFs
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.common.model.DownloadConditions
import com.google.mlkit.common.model.RemoteModelManager
import com.google.mlkit.nl.languageid.LanguageIdentification
import com.google.mlkit.nl.languageid.LanguageIdentificationOptions
import com.google.mlkit.nl.translate.*
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class BestoTranslationModule : Module() {
  private val worker = Executors.newSingleThreadScheduledExecutor()
  private val models by lazy { RemoteModelManager.getInstance() }
  private val detector = lazy {
    LanguageIdentification.getClient(LanguageIdentificationOptions.Builder().setConfidenceThreshold(0.65f).build())
  }
  private var translator: Translator? = null
  private var pair = ""
  private var revision = 0

  private fun release() {
    translator?.close()
    translator = null
    pair = ""
  }

  private fun runJob(promise: Promise, work: () -> Any) {
    worker.execute {
      try { promise.resolve(work()) }
      catch (e: Exception) { promise.reject("TRANSLATION", "Local language operation failed", e) }
    }
  }

  private fun model(code: String) = TranslateRemoteModel.Builder(code).build()

  override fun definition() = ModuleDefinition {
    Name("BestoTranslation")
    Constants("names" to TranslateLanguage.getAllLanguages().associateWith { Locale.forLanguageTag(it).displayLanguage },
      "languages" to TranslateLanguage.getAllLanguages(),
      "deviceLanguage" to Locale.getDefault().toLanguageTag())

    AsyncFunction("identify") { text: String, promise: Promise ->
      runJob(promise) { Tasks.await(detector.value.identifyLanguage(text), 15, TimeUnit.SECONDS) }
    }
    AsyncFunction("installed") { promise: Promise ->
      runJob(promise) {
        Tasks.await(models.getDownloadedModels(TranslateRemoteModel::class.java), 20, TimeUnit.SECONDS).map { it.language }
      }
    }
    AsyncFunction("remove") { code: String, promise: Promise ->
      runJob(promise) {
        release()
        Tasks.await(models.deleteDownloadedModel(model(code)), 30, TimeUnit.SECONDS)
        true
      }
    }
    AsyncFunction("download") { code: String, wifi: Boolean, promise: Promise ->
      val context = appContext.reactContext ?: return@AsyncFunction promise.reject("OFFLINE", "No context", null)
      val network = context.getSystemService(ConnectivityManager::class.java)
      val caps = network.getNetworkCapabilities(network.activeNetwork)
      when {
        caps == null || !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) ->
          promise.reject("OFFLINE", "Network unavailable", null)
        wifi && !caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ->
          promise.reject("WIFI", "Wi-Fi required", null)
        StatFs(context.filesDir.absolutePath).availableBytes < 80L * 1024 * 1024 ->
          promise.reject("STORAGE", "Insufficient storage", null)
        else -> {
          val conditions = DownloadConditions.Builder().apply { if (wifi) requireWifi() }.build()
          models.download(model(code), conditions)
            .addOnSuccessListener { promise.resolve(true) }
            .addOnFailureListener { promise.reject("DOWNLOAD", "Download interrupted", it) }
        }
      }
    }
    AsyncFunction("translate") { text: String, source: String, target: String, promise: Promise ->
      runJob(promise) {
        if (pair != source + target) {
          release()
          translator = Translation.getClient(TranslatorOptions.Builder()
            .setSourceLanguage(source).setTargetLanguage(target).build())
          pair = source + target
        }
        val token = ++revision
        try { Tasks.await(translator!!.translate(text), 45, TimeUnit.SECONDS) }
        finally { worker.schedule({ if (token == revision) release() }, 60, TimeUnit.SECONDS) }
      }
    }
    OnDestroy {
      worker.execute {
        release()
        if (detector.isInitialized()) detector.value.close()
      }
      worker.shutdown()
    }
  }
}
