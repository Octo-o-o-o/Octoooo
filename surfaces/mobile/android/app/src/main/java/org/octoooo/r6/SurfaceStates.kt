package org.octoooo.r6

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp

internal val SurfaceState.presentationReady: Boolean get() = connected && linkPhase == SurfaceLinkPhase.READY

@Composable
internal fun SurfaceStateCard(title: String, detail: String, icon: ImageVector = Icons.Outlined.Info,
                              busy: Boolean = false, actionTitle: String? = null, action: (() -> Unit)? = null, modifier: Modifier = Modifier) {
    Card(modifier.fillMaxWidth().testTag("surface-state-card"), shape = RoundedCornerShape(20.dp)) {
        Column(Modifier.padding(horizontal = 22.dp, vertical = 20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(icon, null, Modifier.size(26.dp), tint = MaterialTheme.colorScheme.primary)
                Text(title, style = MaterialTheme.typography.titleMedium)
                if (busy) {
                    Spacer(Modifier.weight(1f))
                    CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                }
            }
            if (detail.isNotBlank()) {
                Text(detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (actionTitle != null && action != null) {
                Button(action, Modifier.heightIn(min = 44.dp).testTag("state-primary-action")) { Text(actionTitle) }
            }
        }
    }
}

@Composable
internal fun SurfaceConnectionCard(state: SurfaceState, settings: () -> Unit) {
    val title = when(state.linkPhase) {
        SurfaceLinkPhase.VERIFYING -> "正在验证设备授权"
        SurfaceLinkPhase.PAIRING -> "等待你确认配对"
        SurfaceLinkPhase.RECONNECTING -> "暂时无法连接网关"
        SurfaceLinkPhase.REVOKED -> "设备授权已失效"
        SurfaceLinkPhase.FAILED -> "连接没有完成"
        else -> "未连接网关"
    }
    val detail = when(state.linkPhase) {
        SurfaceLinkPhase.VERIFYING -> "验证完成后自动显示用量与事项。"
        SurfaceLinkPhase.PAIRING -> "请在电脑端核对配对码 ${state.pairingCode.orEmpty()} 并批准。"
        SurfaceLinkPhase.RECONNECTING -> "正在尝试重连，请检查网关与网络状态。"
        SurfaceLinkPhase.REVOKED -> "先前的授权已失效，请重新配对。"
        SurfaceLinkPhase.FAILED -> "请检查网关地址与网络后重试。"
        else -> "连接自己的 Anyvia 网关以同步用量与事项。"
    }
    SurfaceStateCard(title, detail, Icons.Outlined.Link,
        busy=state.linkPhase in listOf(SurfaceLinkPhase.VERIFYING,SurfaceLinkPhase.RECONNECTING),
        actionTitle=if(state.linkPhase==SurfaceLinkPhase.UNPAIRED) "连接网关" else "查看连接", action=settings)
}
