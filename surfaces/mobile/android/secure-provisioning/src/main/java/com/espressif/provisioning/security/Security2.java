// Copyright 2022 Espressif Systems (Shanghai) PTE LTD
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

package com.espressif.provisioning.security;

import com.espressif.provisioning.srp6a.BigIntegerUtils;
import com.espressif.provisioning.srp6a.SRP6ClientCredentials;
import com.espressif.provisioning.srp6a.SRP6ClientSession;
import com.espressif.provisioning.srp6a.SRP6CryptoParams;
import com.espressif.provisioning.srp6a.SRP6Exception;
import com.google.protobuf.ByteString;
import com.google.protobuf.InvalidProtocolBufferException;

import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;

import javax.crypto.Cipher;
import javax.crypto.NoSuchPaddingException;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

import espressif.Constants;
import espressif.Sec2;
import espressif.Session;

/**
 * Security 2 (SRP6a and AES-GCM, patch version 1 only).
 */
public class Security2 implements Security {
    private static final int SESSION_STATE_REQUEST1 = 0;
    private static final int SESSION_STATE_RESPONSE1_REQUEST2 = 1;
    private static final int SESSION_STATE_RESPONSE2 = 2;
    private static final int SESSION_STATE_FINISHED = 3;

    private int sessionState = SESSION_STATE_REQUEST1;

    private String userName;

    private Cipher cipher;
    private SRP6ClientSession client;

    private BigInteger clientPublicKey = null;
    private BigInteger devicePublicKey = null;
    private byte[] deviceNonce;
    private byte[] clientProof;
    private byte[] sharedKey;
    private byte[] key;
    private long counter;

    /***
     * Create the patched Security 2 implementation.
     */
    public Security2(String username, String password) {
        this(username, password, 1);
    }

    public Security2(String username, String password, int patchVersion) {

        if (patchVersion != 1 || username == null || username.isEmpty() || password == null || password.isEmpty()) {
            throw new IllegalArgumentException("Security 2 patch 1 and credentials required");
        }
        userName = username;
        try {
            this.cipher = Cipher.getInstance("AES/GCM/NoPadding");
        } catch (NoSuchAlgorithmException | NoSuchPaddingException e) {
            throw new IllegalStateException("AES-GCM is unavailable", e);
        }
        client = new SRP6ClientSession();
        client.step1(username, password);
    }

    @Override
    public byte[] getNextRequestInSession(byte[] hexData) {
        byte[] request = null;
        switch (this.sessionState) {
            case SESSION_STATE_REQUEST1:
                request = this.getStep0Request();
                this.sessionState = SESSION_STATE_RESPONSE1_REQUEST2;
                break;
            case SESSION_STATE_RESPONSE1_REQUEST2:
                this.processStep0Response(hexData);
                request = this.getStep1Request();
                this.sessionState = SESSION_STATE_RESPONSE2;
                break;
            case SESSION_STATE_RESPONSE2:
                this.processStep1Response(hexData);
                this.sessionState = SESSION_STATE_FINISHED;
                break;
            default:
                throw new IllegalStateException("Provisioning session is already complete");
        }
        return request;
    }

    private byte[] getStep0Request() {
        try {
            clientPublicKey = client.getClientPublicKey(SRP6CryptoParams.getInstance(3072, "SHA-512"));
            byte[] publicKeyA = BigIntegerUtils.toFixedWidth(clientPublicKey, 384);

            Sec2.S2SessionCmd0 sessionCmd0 = Sec2.S2SessionCmd0
                    .newBuilder()
                    .setClientUsername(ByteString.copyFrom(userName.getBytes(StandardCharsets.UTF_8)))
                    .setClientPubkey(ByteString.copyFrom(publicKeyA))
                    .build();
            Sec2.Sec2Payload sec2Payload = Sec2.Sec2Payload
                    .newBuilder()
                    .setSc0(sessionCmd0)
                    .build();
            Session.SessionData sessionData = Session.SessionData
                    .newBuilder()
                    .setSecVer(Session.SecSchemeVersion.SecScheme2)
                    .setSec2(sec2Payload)
                    .build();
            return sessionData.toByteArray();
        } catch (Exception e) {
            throw new IllegalStateException("Could not start secure provisioning", e);
        }
    }

    private byte[] getStep1Request() {

        Sec2.S2SessionCmd1 sessionCmd1 = Sec2.S2SessionCmd1
                .newBuilder()
                .setClientProof(ByteString.copyFrom(clientProof))
                .build();
        Sec2.Sec2Payload sec1Payload = Sec2.Sec2Payload
                .newBuilder()
                .setSc1(sessionCmd1)
                .setMsg(Sec2.Sec2MsgType.S2Session_Command1)
                .build();
        Session.SessionData sessionData = Session.SessionData
                .newBuilder()
                .setSecVer(Session.SecSchemeVersion.SecScheme2)
                .setSec2(sec1Payload)
                .build();
        return sessionData.toByteArray();
    }

    private void processStep0Response(byte[] hexData) throws RuntimeException {

        try {
            if (hexData == null) {
                throw new RuntimeException("No response from device");
            }
            Session.SessionData responseData = Session.SessionData.parseFrom(hexData);
            if (responseData.getSecVer() != Session.SecSchemeVersion.SecScheme2 || !responseData.hasSec2() ||
                    responseData.getSec2().getMsg() != Sec2.Sec2MsgType.S2Session_Response0 ||
                    !responseData.getSec2().hasSr0() || responseData.getSec2().getSr0().getStatus() != Constants.Status.Success) {
                throw new RuntimeException("Security version mismatch");
            }

            byte[] deviceSalt = responseData.getSec2().getSr0().getDeviceSalt().toByteArray();
            byte[] devicePubKey = responseData.getSec2().getSr0().getDevicePubkey().toByteArray();

            if (deviceSalt.length < 16 || deviceSalt.length > 64 || devicePubKey.length == 0 || devicePubKey.length > 384) {
                throw new SecurityException("Invalid SRP challenge");
            }

            BigInteger salt = BigIntegerUtils.bigIntegerFromBytes(deviceSalt);
            devicePublicKey = BigIntegerUtils.bigIntegerFromBytes(devicePubKey);

            try {
                SRP6CryptoParams params = SRP6CryptoParams.getInstance(3072, "SHA-512");
                SRP6ClientCredentials clientCredentials = client.step2_for_client_evidence(params, salt, devicePublicKey, deviceSalt);
                BigInteger M1 = clientCredentials.M1;
                clientProof = BigIntegerUtils.toFixedWidth(M1, 64);
            } catch (SRP6Exception e) {
                throw new SecurityException("Invalid SRP challenge", e);
            }
        } catch (InvalidProtocolBufferException e) {
            throw new SecurityException("Invalid SRP challenge", e);
        }
    }

    private void processStep1Response(byte[] hexData) throws RuntimeException {
        try {
            if (hexData == null) {
                throw new RuntimeException("No response from device");
            }

            Session.SessionData responseData = Session.SessionData.parseFrom(hexData);
            if (responseData.getSecVer() != Session.SecSchemeVersion.SecScheme2 || !responseData.hasSec2() ||
                    responseData.getSec2().getMsg() != Sec2.Sec2MsgType.S2Session_Response1 ||
                    !responseData.getSec2().hasSr1() || responseData.getSec2().getSr1().getStatus() != Constants.Status.Success) {
                throw new RuntimeException("Security version mismatch");
            }

            byte[] deviceProof = responseData.getSec2().getSr1().getDeviceProof().toByteArray();
            deviceNonce = responseData.getSec2().getSr1().getDeviceNonce().toByteArray();

            if (deviceProof.length != 64 || deviceNonce.length != 12) {
                throw new SecurityException("Invalid SRP server proof");
            }

            try {
                client.step3(BigIntegerUtils.bigIntegerFromBytes(deviceProof));
            } catch (SRP6Exception e) {
                throw new SecurityException("SRP server proof was rejected", e);
            }

            sharedKey = BigIntegerUtils.toFixedWidth(client.K, 64);
            key = Arrays.copyOfRange(sharedKey, 0, 32);

            counter = Integer.toUnsignedLong((deviceNonce[8] & 0xFF) << 24 | (deviceNonce[9] & 0xFF) << 16 | (deviceNonce[10] & 0xFF) << 8 | (deviceNonce[11] & 0xFF));
            if (counter == 0) throw new SecurityException("Invalid GCM nonce counter");

        } catch (InvalidProtocolBufferException e) {
            throw new SecurityException("Invalid SRP server proof", e);
        }
    }

    public synchronized byte[] encrypt(byte[] data) {
        return crypt(Cipher.ENCRYPT_MODE, data);
    }

    public synchronized byte[] decrypt(byte[] data) {
        return crypt(Cipher.DECRYPT_MODE, data);
    }

    private byte[] crypt(int mode, byte[] data) {
        if (sessionState != SESSION_STATE_FINISHED || key == null || deviceNonce == null || data == null ||
                counter == 0 || counter > 0xffffffffL) throw new SecurityException("Secure session is unavailable");
        byte[] nonce = Arrays.copyOf(deviceNonce, 12);
        System.arraycopy(intToBigEndian((int)counter++), 0, nonce, 8, 4);
        try {
            cipher.init(mode, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, nonce));
            return cipher.doFinal(data);
        } catch (GeneralSecurityException e) {
            throw new SecurityException("Provisioning message authentication failed", e);
        }
    }

    private byte[] intToBigEndian(int value) {
        return new byte[]{
                (byte) (value >> 24),
                (byte) (value >> 16),
                (byte) (value >> 8),
                (byte) value
        };
    }
}
