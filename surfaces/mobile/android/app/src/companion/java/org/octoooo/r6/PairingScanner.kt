package org.octoooo.r6

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.compose.runtime.Composable
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions

@Composable
internal fun rememberPairingScanner(onResult: (String?) -> Unit): () -> Unit {
    val scanner = rememberLauncherForActivityResult(ScanContract()) { result -> onResult(result.contents) }
    return { scanner.launch(ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE)
        .setPrompt("扫描网关配对二维码").setBeepEnabled(false).setOrientationLocked(false)) }
}
