import { media } from '@kit.MediaKit';

/** 手机/平板原生播放。默认不自动开口。没有真机签名验证前不能当成已验收。 */
export class PresentationPlayback {
  private player: media.AVPlayer | null = null;
  private occupant: string = 'idle';
  desiredSpeech: boolean = false;
  desiredAvatar: boolean = false;

  claim(next: string): boolean {
    if (next === 'recording') {
      this.occupant = next;
      return true;
    }
    if (this.occupant === 'recording') return false;
    this.occupant = next;
    return true;
  }

  async playFd(fd: number, offset: number, length: number): Promise<string> {
    if (!this.desiredSpeech) return 'disabled';
    if (!this.claim('speech')) return 'busy';
    const player = await media.createAVPlayer();
    this.player = player;
    player.fdSrc = { fd, offset, length };
    player.on('stateChange', (state: string) => {
      if (state === 'initialized') {
        player.prepare();
      }
      if (state === 'prepared') {
        player.play();
      }
      if (state === 'completed' || state === 'error') {
        this.stop();
      }
    });
    return 'started';
  }

  stop(): void {
    if (this.player !== null) {
      this.player.pause();
      this.player.release();
      this.player = null;
    }
    if (this.occupant === 'speech') this.occupant = 'idle';
  }
}

export const GT3_PRESENTATION = { audio: 'unsupported', avatar: 'static' };
