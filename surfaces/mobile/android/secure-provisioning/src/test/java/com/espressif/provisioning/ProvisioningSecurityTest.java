package com.espressif.provisioning;

import static org.junit.Assert.*;

import com.espressif.provisioning.listeners.ResponseListener;
import com.espressif.provisioning.security.Security2;
import com.espressif.provisioning.srp6a.BigIntegerUtils;
import com.espressif.provisioning.srp6a.SRP6CryptoParams;
import com.espressif.provisioning.srp6a.SRP6Routines;
import com.espressif.provisioning.srp6a.XRoutineWithUserIdentity;
import com.espressif.provisioning.transport.Transport;
import com.google.protobuf.ByteString;
import org.json.JSONObject;
import org.junit.Test;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import espressif.Sec2;

public class ProvisioningSecurityTest {
    @Test public void rejectsDowngradeMissingPatchAndMissingProof() throws Exception {
        JSONObject good = new JSONObject().put("sec_ver", 2).put("sec_patch_ver", 1);
        assertTrue(ProvisioningPolicy.accepts(good, List.of(), "anyvia", "one-time-proof"));
        assertFalse(ProvisioningPolicy.accepts(new JSONObject().put("sec_ver", 1).put("sec_patch_ver", 1), List.of(), "anyvia", "proof"));
        assertFalse(ProvisioningPolicy.accepts(new JSONObject().put("sec_ver", 2), List.of(), "anyvia", "proof"));
        assertFalse(ProvisioningPolicy.accepts(good, List.of("no_pop"), "anyvia", "proof"));
        assertFalse(ProvisioningPolicy.accepts(good, List.of(), "anyvia", ""));
    }

    private static byte[] challenge() {
        byte[] salt = new byte[16]; Arrays.fill(salt, (byte)0x35);
        byte[] publicKey = new byte[] { 2 };
        Sec2.S2SessionResp0 body = Sec2.S2SessionResp0.newBuilder()
                .setDeviceSalt(ByteString.copyFrom(salt)).setDevicePubkey(ByteString.copyFrom(publicKey)).build();
        return espressif.Session.SessionData.newBuilder().setSecVer(espressif.Session.SecSchemeVersion.SecScheme2)
                .setSec2(Sec2.Sec2Payload.newBuilder().setMsg(Sec2.Sec2MsgType.S2Session_Response0).setSr0(body)).build().toByteArray();
    }

    private static byte[] forgedProof() {
        byte[] nonce = new byte[12]; nonce[11] = 1;
        byte[] proof = new byte[64]; Arrays.fill(proof, (byte)0x5a);
        Sec2.S2SessionResp1 body = Sec2.S2SessionResp1.newBuilder()
                .setDeviceProof(ByteString.copyFrom(proof)).setDeviceNonce(ByteString.copyFrom(nonce)).build();
        return espressif.Session.SessionData.newBuilder().setSecVer(espressif.Session.SecSchemeVersion.SecScheme2)
                .setSec2(Sec2.Sec2Payload.newBuilder().setMsg(Sec2.Sec2MsgType.S2Session_Response1).setSr1(body)).build().toByteArray();
    }

    @Test public void forgedServerProofCannotEstablishOrSendCredentials() {
        AtomicInteger sends = new AtomicInteger();
        Transport transport = (path, data, callback) -> {
            int index = sends.incrementAndGet();
            callback.onSuccess(index == 1 ? challenge() : forgedProof());
        };
        Session session = new Session(transport, new Security2("anyvia", "one-time-proof", 1));
        AtomicBoolean established = new AtomicBoolean(), failed = new AtomicBoolean();
        session.init(null, new Session.SessionListener() {
            @Override public void OnSessionEstablished() { established.set(true); }
            @Override public void OnSessionEstablishFailed(Exception e) { failed.set(true); }
        });
        assertFalse(established.get()); assertTrue(failed.get()); assertFalse(session.isEstablished());
        AtomicBoolean sent = new AtomicBoolean();
        session.sendDataToDevice("gateway", new byte[]{1,2,3}, new ResponseListener() {
            @Override public void onSuccess(byte[] data) { sent.set(true); }
            @Override public void onFailure(Exception e) { }
        });
        assertFalse(sent.get()); assertEquals(2, sends.get());
    }

    // Simulates the ESP-IDF SRP6a/Security 2 message framing; real board interop is a separate test.
    @Test public void verifiedPeerExchangesEncryptedRequestsAndRejectsAlteredResponse() {
        final byte[] salt = new byte[16]; Arrays.fill(salt, (byte)0x35); salt[0] = 0;
        final byte[] nonce = new byte[12]; nonce[0] = 0x31; nonce[11] = 1;
        final byte[] username = "anyvia".getBytes(StandardCharsets.UTF_8);
        final byte[] password = "one-time-proof".getBytes(StandardCharsets.UTF_8);
        final SRP6CryptoParams p = SRP6CryptoParams.getInstance(3072, "SHA-512");
        final SRP6Routines srp = new SRP6Routines();
        final BigInteger b = new BigInteger("138327825697355210340043104092834017387");
        final BigInteger x = new XRoutineWithUserIdentity().computeX(p.getMessageDigestInstance(), salt, username, password);
        final BigInteger v = srp.computeVerifier(p.N, p.g, x);
        final BigInteger k = srp.computeK(p.getMessageDigestInstance(), p.N, p.g);
        final BigInteger serverPublic = srp.computePublicServerValue(p.N, p.g, k, v, b);
        final byte[] serverPublicBytes = BigIntegerUtils.bigIntegerToBytes(serverPublic);
        final byte[][] shared = new byte[1][];
        final byte[][] clientPublic = new byte[1][];
        final byte[][] expectedClientProof = new byte[1][];
        final AtomicInteger calls = new AtomicInteger();
        final AtomicBoolean tamper = new AtomicBoolean(false);

        Transport transport = (path, data, callback) -> {
            try {
                int call = calls.getAndIncrement();
                if (call == 0) {
                    espressif.Session.SessionData request = espressif.Session.SessionData.parseFrom(data);
                    assertArrayEquals(username, request.getSec2().getSc0().getClientUsername().toByteArray());
                    clientPublic[0] = request.getSec2().getSc0().getClientPubkey().toByteArray();
                    assertEquals(384, clientPublic[0].length);
                    BigInteger a = BigIntegerUtils.bigIntegerFromBytes(clientPublic[0]);
                    BigInteger u = srp.computeU(p.getMessageDigestInstance(), p.N, a, serverPublic);
                    BigInteger sessionKey = srp.computeSessionKey(p.N, v, u, a, b);
                    shared[0] = p.getMessageDigestInstance().digest(BigIntegerUtils.bigIntegerToBytes(sessionKey));
                    MessageDigest hash = p.getMessageDigestInstance();
                    byte[] hn = hash.digest(BigIntegerUtils.bigIntegerToBytes(p.N));
                    byte[] hg = hash.digest(BigIntegerUtils.toFixedWidth(p.g, 384));
                    byte[] hi = hash.digest(username);
                    for (int i=0; i<hn.length; i++) hn[i] ^= hg[i];
                    hash.update(hn); hash.update(hi); hash.update(salt);
                    hash.update(clientPublic[0]); hash.update(serverPublicBytes);
                    expectedClientProof[0] = hash.digest(shared[0]);
                    Sec2.S2SessionResp0 response = Sec2.S2SessionResp0.newBuilder()
                            .setDeviceSalt(ByteString.copyFrom(salt)).setDevicePubkey(ByteString.copyFrom(serverPublicBytes)).build();
                    callback.onSuccess(espressif.Session.SessionData.newBuilder().setSecVer(espressif.Session.SecSchemeVersion.SecScheme2)
                            .setSec2(Sec2.Sec2Payload.newBuilder().setMsg(Sec2.Sec2MsgType.S2Session_Response0).setSr0(response)).build().toByteArray());
                } else if (call == 1) {
                    byte[] proof = espressif.Session.SessionData.parseFrom(data).getSec2().getSc1().getClientProof().toByteArray();
                    assertArrayEquals(expectedClientProof[0], proof);
                    MessageDigest hash = p.getMessageDigestInstance();
                    hash.update(clientPublic[0]); hash.update(proof);
                    Sec2.S2SessionResp1 response = Sec2.S2SessionResp1.newBuilder()
                            .setDeviceProof(ByteString.copyFrom(hash.digest(shared[0]))).setDeviceNonce(ByteString.copyFrom(nonce)).build();
                    callback.onSuccess(espressif.Session.SessionData.newBuilder().setSecVer(espressif.Session.SecSchemeVersion.SecScheme2)
                            .setSec2(Sec2.Sec2Payload.newBuilder().setMsg(Sec2.Sec2MsgType.S2Session_Response1).setSr1(response)).build().toByteArray());
                } else {
                    assertEquals("gateway", path);
                    byte[] iv = nonce.clone(); iv[11] = (byte)(1 + 2*(call-2));
                    SecretKeySpec key = new SecretKeySpec(Arrays.copyOf(shared[0], 32), "AES");
                    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                    cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, iv));
                    assertArrayEquals(new byte[]{1,2,3}, cipher.doFinal(data));
                    iv[11]++;
                    cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(128, iv));
                    byte[] response = cipher.doFinal(new byte[]{4,5,6});
                    if (tamper.get()) response[0] ^= 1;
                    callback.onSuccess(response);
                }
            } catch (Exception error) { callback.onFailure(error); }
        };
        Session session = new Session(transport, new Security2("anyvia", "one-time-proof", 1));
        AtomicBoolean established = new AtomicBoolean();
        session.init(null, new Session.SessionListener() {
            @Override public void OnSessionEstablished() { established.set(true); }
            @Override public void OnSessionEstablishFailed(Exception e) { fail("verified peer was rejected"); }
        });
        assertTrue(established.get());
        AtomicBoolean received = new AtomicBoolean();
        session.sendDataToDevice("gateway", new byte[]{1,2,3}, new ResponseListener() {
            @Override public void onSuccess(byte[] data) { assertArrayEquals(new byte[]{4,5,6}, data); received.set(true); }
            @Override public void onFailure(Exception e) { fail("encrypted exchange failed"); }
        });
        assertTrue(received.get());
        tamper.set(true);
        AtomicBoolean rejected = new AtomicBoolean();
        session.sendDataToDevice("gateway", new byte[]{1,2,3}, new ResponseListener() {
            @Override public void onSuccess(byte[] data) { fail("altered response was accepted"); }
            @Override public void onFailure(Exception e) { rejected.set(true); }
        });
        assertTrue(rejected.get()); assertFalse(session.isEstablished());
    }
}
