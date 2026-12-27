import "./styles.css";
import { GameApp } from "./core/gameApp.js";

async function bootstrap(): Promise<void> {
  const bootOverlay = document.querySelector<HTMLElement>("#boot-overlay")!;
  const hudOverlay = document.querySelector<HTMLElement>("#hud-overlay")!;
  await GameApp.create(bootOverlay, hudOverlay);
}

void bootstrap();
