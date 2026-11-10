package com.espressif.provisioning;

import org.json.JSONObject;
import java.util.List;

/** Do not negotiate a weaker or unpatched session with an untrusted peer. */
public final class ProvisioningPolicy {
    private ProvisioningPolicy() {}

    public static boolean accepts(JSONObject info, List<String> capabilities, String username, String proof) {
        return info != null && info.optInt("sec_ver", -1) == 2 && info.optInt("sec_patch_ver", -1) == 1 &&
                capabilities != null && !capabilities.contains("no_pop") &&
                username != null && !username.isEmpty() && proof != null && !proof.isEmpty();
    }
}
