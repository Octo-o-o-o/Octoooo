import { BusinessError } from '@kit.BasicServicesKit';
import { describe, it, expect } from '@ohos/hypium';
import { abilityDelegatorRegistry } from '@kit.TestKit';
import { PresentationPlayback, consumeAssignedSpeech, spritePose } from '../../../main/ets/model/Presentation';
import { CredentialVault, DeviceCredentials } from '../../../main/ets/model/CredentialVault';
import { SurfaceClient } from '../../../main/ets/model/SurfaceClient';

function wait(ms: number): Promise<void> { return new Promise<void>((resolve: () => void) => { setTimeout(resolve, ms); }); }
class SpeechFixture extends SurfaceClient {
  renewEntered: boolean = false;
  terminal: string = '';
  releaseRenew: (() => void) | null = null;
  constructor() { super((): void => {}); }
  async presentationText(path: string, post: boolean = false, body: string = ''): Promise<string> {
    if (path.endsWith('/bootstrap')) return '{"tts":{"desired_enabled":true}}';
    if (path.endsWith('/start')) return JSON.stringify({ may_play: true, fence_id: 'dddddddddddddddddddddddddddddddd', expires_at: Date.now() + 1500 });
    if (path.endsWith('/renew')) {
      this.renewEntered = true;
      await new Promise<void>((resolve: () => void) => { this.releaseRenew = resolve; });
      return JSON.stringify({ expires_at: Date.now() + 1500 });
    }
    if (path.endsWith('/playback') || path.endsWith('/cancel')) { this.terminal = body; return '{}'; }
    return '{"state":"ready"}';
  }
  async presentationBytes(path: string): Promise<ArrayBuffer> {
    const buffer = new ArrayBuffer(44 + 24000 * 2 * 4);
    const view = new DataView(buffer);
    view.setUint32(0, 0x52494646); view.setUint32(4, buffer.byteLength - 8, true);
    view.setUint32(8, 0x57415645); view.setUint32(12, 0x666d7420); view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, 24000, true);
    view.setUint32(28, 48000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    view.setUint32(36, 0x64617461); view.setUint32(40, buffer.byteLength - 44, true);
    return buffer;
  }
}
export default function presentationTests(): void {
  const endpoint = abilityDelegatorRegistry.getArguments().parameters['-s presentationEndpoint'];
  if (typeof endpoint === 'string' && endpoint.length > 0) {
    describe('PresentationHardwareRouting', (): void => {
      it('routePairedDeviceToValidationGateway', 0, (): void => {
        const vault = new CredentialVault();
        const backup = new CredentialVault('octoooo-presentation-hardware-backup');
        const current = vault.load();
        expect(current !== null).assertTrue();
        if (current === null) return;
        if (endpoint === 'restore') {
          const original = backup.load();
          expect(original !== null).assertTrue();
          if (original !== null) { vault.save(original); backup.clear(); }
        } else {
          expect(/^https:\/\/|^http:\/\/192\.168\./.test(endpoint)).assertTrue();
          let original: DeviceCredentials | null = null;
          try { original = backup.load(); } catch (error) {
            if ((error as BusinessError).code !== 24000002) throw new Error('Backup vault unavailable: ' + (error as BusinessError).code);
          }
          if (original === null) backup.save(current);
          vault.save({ endpoint: endpoint, deviceId: current.deviceId, token: current.token });
        }
        console.info('PRESENTATION_DEVICE_ID=' + current.deviceId);
      });
    });
  }
  describe('PresentationRuntime', (): void => {
    it('leaseStopsNativePlayerWhileRenewIsPending', 0, async (): Promise<void> => {
      const client = new SpeechFixture(); const player = new PresentationPlayback();
      const context = abilityDelegatorRegistry.getAbilityDelegator().getAppContext();
      const pending = consumeAssignedSpeech(client, player, context.cacheDir, (): number => 1, 1, '', '', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
      try {
        for (let i = 0; i < 60 && !client.renewEntered; i++) await wait(50);
        expect(client.renewEntered).assertTrue();
        await wait(800);
        expect(player.playing()).assertFalse();
      } finally { if (client.releaseRenew !== null) client.releaseRenew(); player.stop(); }
      await pending;
      expect(client.terminal.includes('cancelled')).assertTrue();
    });
    it('recordingPreventsSpeechAndPoseCloses', 0, async (): Promise<void> => {
      const player = new PresentationPlayback(); player.desiredSpeech = true; player.claim('recording');
      expect(await player.playFd(-1, 0, 1)).assertEqual('busy');
      expect(player.playing()).assertFalse();
      expect(spritePose(20, 20, [0, 0.9], true, true)).assertEqual('mouth_open');
      expect(spritePose(20, 20, [0, 0.9], true, false)).assertEqual('mouth_closed');
    });
  });
}
