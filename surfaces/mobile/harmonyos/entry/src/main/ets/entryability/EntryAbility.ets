import { DEBUG } from 'BuildProfile';
import { UIAbility, Want, AbilityConstant } from '@kit.AbilityKit';
import { pushService } from '@kit.PushKit';
import { SurfaceLifecycle } from '../model/SurfaceLifecycle';
import { window } from '@kit.ArkUI';
export default class EntryAbility extends UIAbility {
  onCreate(want: Want, _: AbilityConstant.LaunchParam): void {
    AppStorage.setOrCreate('r6Fixture', DEBUG && want.parameters?.r6Fixture === 'true');
    if (AppStorage.get<boolean>('r6Fixture') !== true) {
      try { pushService.receiveMessage('DEFAULT', this, () => { SurfaceLifecycle.notice?.(); }); } catch (_) {}
    }
  }
  onForeground(): void { SurfaceLifecycle.foreground?.(); }
  onBackground(): void { SurfaceLifecycle.background?.(); }
  onNewWant(_: Want, __: AbilityConstant.LaunchParam): void { SurfaceLifecycle.foreground?.(); }
  onWindowStageCreate(stage: window.WindowStage): void {
    stage.loadContent('pages/Index', async (err): Promise<void> => {
      if (err && err.code) { return; }
      try {
        const main: window.Window = stage.getMainWindowSync();
        await main.setWindowLayoutFullScreen(true);
        await main.setSpecificSystemBarEnabled('status', false);
        await main.setSpecificSystemBarEnabled('navigationIndicator', false);
        try { main.setWindowDecorVisible(false); } catch (_) {}
      } catch (_) {}
    });
  }
}
