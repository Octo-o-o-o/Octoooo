package org.octoooo.r6

import androidx.compose.runtime.Composable

// The companion pairing page is not mounted by the display product.
@Composable
internal fun rememberPairingScanner(onResult: (String?) -> Unit): () -> Unit = {}
