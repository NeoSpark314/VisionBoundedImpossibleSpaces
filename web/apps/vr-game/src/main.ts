import { detectMode, showBootFailure } from "./ui/bootOverlay.js";

async function bootstrap(): Promise<void> {
  const boot = document.querySelector<HTMLElement>("#boot-overlay")!;
  const hud = document.querySelector<HTMLElement>("#hud-overlay")!;
  try {
    if (import.meta.env.DEV) {
      const explorer = new URL("/", location.href);
      explorer.port = "5173";
      boot.querySelector<HTMLAnchorElement>("#explorer")!.href = explorer.href;
    }
    const mode = detectMode(navigator.xr);
    const { GameApp } = await import("./core/gameApp.js");
    await GameApp.create(boot, hud, { mode });
  } catch (error) {
    showBootFailure(boot, error);
  }
}

void bootstrap();
