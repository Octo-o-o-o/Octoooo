package org.octoooo.r6

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp

internal val SurfaceState.presentationReady: Boolean get() = connected && linkPhase == SurfaceLinkPhase.READY

@Composable
internal fun SurfaceStateCard(title: String, detail: String, icon: ImageVector = Icons.Outlined.Info,
                              busy: Boolean = false, actionTitle: String? = null, action: (() -> Unit)? = null, modifier: Modifier = Modifier) {
    Card(modifier.fillMaxWidth().testTag("surface-state-card"), shape = RoundedCornerShape(24.dp)) {
        Column(Modifier.padding(24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Icon(icon, null, Modifier.size(32.dp), tint = MaterialTheme.colorScheme.primary)
                if (busy) CircularProgressIndicator(Modifier.size(28.dp), strokeWidth = 2.dp)
            }
            Text(title, style = MaterialTheme.typography.titleLarge)
            Text(detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (actionTitle != null && action != null) Button(action, Modifier.heightIn(min = 48.dp).testTag("state-primary-action")) { Text(actionTitle) }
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
        else -> "连接后，让事情来到手边"
    }
    val detail = when(state.linkPhase) {
        SurfaceLinkPhase.VERIFYING -> "正在核对这台设备的访问权限。验证完成后，再显示你的用量与事项。"
        SurfaceLinkPhase.PAIRING -> "请在网关管理页核对配对码 ${state.pairingCode.orEmpty()}，并选择此设备可以查看的内容。"
        SurfaceLinkPhase.RECONNECTING -> "正在尝试恢复连接。请检查设备与网关的网络，恢复前不显示旧的私人内容。"
        SurfaceLinkPhase.REVOKED -> "先前的授权已失效。重新配对后，由你选择这台设备可以访问的内容。"
        SurfaceLinkPhase.FAILED -> "请检查网关地址、网络和设备授权，再从连接设置重试。"
        else -> "连接自己的 Anyvia 网关，并明确授权这台设备。未连接时也可以先整理本机草稿。"
    }
    SurfaceStateCard(title, detail, Icons.Outlined.Link,
        busy=state.linkPhase in listOf(SurfaceLinkPhase.VERIFYING,SurfaceLinkPhase.RECONNECTING),
        actionTitle=if(state.linkPhase==SurfaceLinkPhase.UNPAIRED) "连接我的网关" else "检查连接与授权", action=settings)
}
