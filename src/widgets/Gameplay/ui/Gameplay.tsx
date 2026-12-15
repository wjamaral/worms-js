import { botController, isBotTurn } from '@entities/Bot/model/controller';
import { livingTeamWorms, type MatchConfig, teamCurrentHp } from '@entities/Match/model/match';
import { WEAPON } from '@entities/Weapon/model/config';
import { equipmentProgress } from '@entities/Weapon/model/presentation';
import { WORLD_ZOOM, worldLayout } from '@entities/World/model/presentation';
import { clampCameraX, edgePanDirection, type GameWorld } from '@entities/World/model/world';
import { WORM } from '@entities/Worm/model/config';
import { type WormPresentation, WormVisual } from '@entities/Worm/ui/WormVisual';
import { useFrame, useThree } from '@react-three/fiber';
import { viewportScale } from '@shared/lib/viewport';
import { type RefObject, Suspense, useEffect, useMemo, useRef } from 'react';
import { OrthographicCamera } from 'three';
import { useI18n } from '../../../shared/i18n';
import type { OnlineMatch } from '../../../shared/realtime/onlineMatch';
import {
	advanceCamera,
	aftermathWorm,
	createCameraControl,
	createShotCamera,
	followActiveCamera,
	panCamera,
	scaleCameraZoom,
	shotCameraTarget,
	wheelCameraZoom,
	zoomCameraAt,
} from '../model/camera';
import { GameplayControls } from '../model/controls';
import { matchOutro } from '../model/matchPresentation';
import type { GameMode } from '../model/saveGame';
import type { Game } from '../model/simulation';
import {
	activeWorm,
	advanceGame,
	cancelGameInput,
	createGame,
	followCamera,
} from '../model/simulation';
import { canControlWorm, canDetonateSheep, canPrepareTurn, canRetreat } from '../model/turns';
import { DrowningVisuals } from './DrowningVisuals';
import { MatchHud } from './MatchHud';
import { PauseMenu } from './PauseMenu';
import { TouchControls } from './TouchControls';
import { WeaponNotice } from './WeaponNotice';
import { WeaponOverlay } from './WeaponOverlay';
import { WeaponVisuals } from './WeaponVisuals';

function controlsEnabled(game: Game, online: OnlineMatch | undefined, blocked: boolean) {
	return online
		? online.canSubmit && !online.menuOpen && !blocked
		: !isBotTurn(game) &&
				(canControlWorm(game) ||
					canPrepareTurn(game) ||
					canRetreat(game) ||
					canDetonateSheep(game));
}

function ReadySignal({ onReady }: { onReady: () => void }) {
	const sent = useRef(false);
	useFrame(() => {
		if (!sent.current) {
			sent.current = true;
			onReady();
		}
	});
	return null;
}

export function Gameplay({
	world,
	statusRef,
	onReady,
	matchConfig,
	onExit,
	initialGame,
	online,
	onlinePing,
	mode = 'pvp',
	active: sessionActive = true,
}: {
	world: GameWorld;
	statusRef: RefObject<HTMLOutputElement | null>;
	onReady: () => void;
	matchConfig: MatchConfig;
	onExit: () => void;
	initialGame?: Game;
	online?: OnlineMatch;
	onlinePing?: number;
	mode?: GameMode;
	active?: boolean;
}) {
	const layout = useMemo(() => worldLayout(world), [world]);
	const game = useMemo(
		() => initialGame ?? createGame(world, matchConfig),
		[world, matchConfig, initialGame]
	);
	const { t } = useI18n();
	const controls = useMemo(() => new GameplayControls(), []);
	const { camera, size, gl } = useThree();
	const baseZoom = WORLD_ZOOM * viewportScale(size.width, size.height);
	const cameraControl = useMemo(() => createCameraControl(), []);
	useEffect(() => {
		if (camera instanceof OrthographicCamera) {
			camera.zoom = baseZoom * cameraControl.zoomScale;
			camera.updateProjectionMatrix();
		}
	}, [camera, cameraControl, baseZoom]);
	const presentation = useMemo<WormPresentation>(() => ({ interpolationAlpha: 0 }), []);
	const lastStatus = useRef(-Infinity);

	const cameraTurn = useRef(-1);
	const aftermathId = useRef<string | null>(null);
	const trackedShot = useRef<number | null>(null);
	const shotCamera = useMemo(() => createShotCamera(), []);
	useEffect(() => {
		if (!sessionActive) return;
		const down = (event: KeyboardEvent) => {
			if (
				event.ctrlKey ||
				event.metaKey ||
				event.altKey ||
				(event.target instanceof HTMLElement &&
					(event.target.isContentEditable ||
						event.target.closest('[data-touch-controls]') ||
						['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)))
			)
				return;
			if (gl.domElement.dataset.weaponMenu || game.paused || online?.menuOpen) return;
			controls.setEnabled(controlsEnabled(game, online, Boolean(gl.domElement.dataset.weaponMenu)));
			if (controls.press(event.code, event.repeat)) {
				event.preventDefault();
			}
		};
		const up = (event: KeyboardEvent) => controls.release(event.code);
		const clear = () => {
			controls.clear();
			if (online) online.neutralize();
			else cancelGameInput(game);
		};
		const visibility = () => {
			if (document.hidden) clear();
		};
		window.addEventListener('keydown', down);
		window.addEventListener('keyup', up);
		window.addEventListener('blur', clear);
		document.addEventListener('visibilitychange', visibility);
		return () => {
			window.removeEventListener('keydown', down);
			window.removeEventListener('keyup', up);
			window.removeEventListener('blur', clear);
			document.removeEventListener('visibilitychange', visibility);
			clear();
		};
	}, [controls, game, gl, sessionActive, online]);
	useEffect(() => {
		if (!sessionActive || !(camera instanceof OrthographicCamera)) return;
		const canvas = gl.domElement;
		let drag: { id: number; x: number; y: number } | undefined;
		const originalTouchAction = canvas.style.touchAction;
		const fingers = new Map<number, { x: number; y: number }>();
		canvas.style.touchAction = 'none';
		const blocked = () => game.paused || online?.menuOpen || canvas.dataset.weaponMenu;
		const inspect = () => {
			cameraControl.inspecting = true;
			cameraControl.following = false;
			cameraControl.panDirection = 0;
		};
		const position = (x: number, y: number) => {
			camera.position.x = clampCameraX(x, world.width, (camera.right - camera.left) / camera.zoom);
			camera.position.y = Math.max(world.terrain.bottom, Math.min(layout.cloudTop, y));
		};
		const zoomAt = (scale: number, x: number, y: number, bounds: DOMRect) => {
			if (scale === cameraControl.zoomScale) return;
			const zoom = baseZoom * scale;
			const next = zoomCameraAt(
				camera.position,
				{
					x: ((x - bounds.left) / bounds.width - 0.5) * (camera.right - camera.left),
					y: (0.5 - (y - bounds.top) / bounds.height) * (camera.top - camera.bottom),
				},
				camera.zoom,
				zoom
			);
			inspect();
			cameraControl.zoomScale = scale;
			camera.zoom = zoom;
			camera.updateProjectionMatrix();
			position(next.x, next.y);
		};
		const wheel = (event: WheelEvent) => {
			if (blocked() || event.ctrlKey || event.metaKey) return;
			const bounds = canvas.getBoundingClientRect();
			if (!bounds.width || !bounds.height) return;
			event.preventDefault();
			const pixels =
				event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? bounds.height : 1);
			zoomAt(
				wheelCameraZoom(cameraControl.zoomScale, pixels),
				event.clientX,
				event.clientY,
				bounds
			);
		};
		const translate = (dx: number, dy: number, bounds: DOMRect) => {
			position(
				camera.position.x - (dx * (camera.right - camera.left)) / (bounds.width * camera.zoom),
				camera.position.y + (dy * (camera.top - camera.bottom)) / (bounds.height * camera.zoom)
			);
		};
		const start = (event: PointerEvent) => {
			if (event.pointerType === 'touch') {
				if (blocked() || fingers.size === 2) return;
				fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
				canvas.setPointerCapture(event.pointerId);
				if (fingers.size === 2) {
					inspect();
					cameraControl.dragging = true;
				}
				return;
			}
			if (blocked() || event.button !== 0 || event.pointerType !== 'mouse' || drag) return;
			drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
			canvas.setPointerCapture(event.pointerId);
		};
		const finish = () => {
			const id = drag?.id;
			drag = undefined;
			const touchIds = [...fingers.keys()];
			fingers.clear();
			for (const touchId of touchIds) {
				if (canvas.hasPointerCapture(touchId)) canvas.releasePointerCapture(touchId);
			}
			cameraControl.dragging = false;
			panCamera(cameraControl, 0);
			if (id !== undefined && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
		};
		const end = (event: PointerEvent) => {
			if (fingers.delete(event.pointerId)) cameraControl.dragging = fingers.size > 0;
			else if (event.pointerId === drag?.id) finish();
		};
		const move = (event: PointerEvent) => {
			const bounds = canvas.getBoundingClientRect();
			if (event.pointerType === 'touch') {
				const previous = fingers.get(event.pointerId);
				if (!previous || blocked() || !bounds.width || !bounds.height) return;
				const next = { x: event.clientX, y: event.clientY };
				const dx = next.x - previous.x;
				const dy = next.y - previous.y;
				if (!cameraControl.dragging && Math.hypot(dx, dy) < 3) return;
				fingers.set(event.pointerId, next);
				inspect();
				cameraControl.dragging = true;
				const other = [...fingers].find(([id]) => id !== event.pointerId)?.[1];
				if (other) {
					const before = Math.hypot(previous.x - other.x, previous.y - other.y);
					const after = Math.hypot(next.x - other.x, next.y - other.y);
					if (before > 1 && after > 1)
						zoomAt(
							scaleCameraZoom(cameraControl.zoomScale, after / before),
							(previous.x + other.x) / 2,
							(previous.y + other.y) / 2,
							bounds
						);
					translate(dx / 2, dy / 2, bounds);
				} else translate(dx, dy, bounds);
				return;
			}
			if (drag?.id === event.pointerId) {
				if (blocked() || !(event.buttons & 1)) {
					finish();
					return;
				}
				const dx = event.clientX - drag.x;
				const dy = event.clientY - drag.y;
				if (!bounds.width || !bounds.height || (!cameraControl.dragging && Math.hypot(dx, dy) < 3))
					return;
				inspect();
				cameraControl.dragging = true;
				translate(dx, dy, bounds);
				drag.x = event.clientX;
				drag.y = event.clientY;
				return;
			}
			const inside =
				event.clientX >= bounds.left &&
				event.clientX <= bounds.right &&
				event.clientY >= bounds.top &&
				event.clientY <= bounds.bottom;
			panCamera(
				cameraControl,
				edgePanDirection(
					inside && !cameraControl.inspecting && canControlWorm(game) && !blocked()
						? event.clientX - bounds.left
						: null,
					bounds.width
				)
			);
		};
		const leave = () => panCamera(cameraControl, 0);
		window.addEventListener('pointermove', move);
		window.addEventListener('blur', finish);
		canvas.addEventListener('wheel', wheel, { passive: false });
		canvas.addEventListener('pointerdown', start);
		canvas.addEventListener('pointerup', end);
		canvas.addEventListener('pointercancel', end);
		canvas.addEventListener('lostpointercapture', end);
		canvas.addEventListener('pointerleave', leave);
		return () => {
			window.removeEventListener('pointermove', move);
			window.removeEventListener('blur', finish);
			canvas.removeEventListener('wheel', wheel);
			canvas.removeEventListener('pointerdown', start);
			canvas.removeEventListener('pointerup', end);
			canvas.removeEventListener('pointercancel', end);
			canvas.removeEventListener('lostpointercapture', end);
			canvas.removeEventListener('pointerleave', leave);
			canvas.style.touchAction = originalTouchAction;
			finish();
		};
	}, [baseZoom, camera, cameraControl, game, gl, layout.cloudTop, online, sessionActive, world]);
	useFrame((_, delta) => {
		if (game.paused || !sessionActive) return;
		controls.setEnabled(controlsEnabled(game, online, Boolean(gl.domElement.dataset.weaponMenu)));
		const input = controls.consume();
		if (online) {
			online.propose(input);
			online.advance(delta);
		} else advanceGame(game, world, input, delta);
		controls.setEnabled(controlsEnabled(game, online, Boolean(gl.domElement.dataset.weaponMenu)));
		const zoom = camera instanceof OrthographicCamera ? camera.zoom : baseZoom;
		const active = activeWorm(game);
		const shot = game.projectiles[0];
		if (cameraTurn.current !== game.match.turnIndex) {
			cameraTurn.current = game.match.turnIndex;
			aftermathId.current = null;
			Object.assign(shotCamera, createShotCamera());
			followActiveCamera(cameraControl);
		}
		if (
			trackedShot.current !== (shot?.id ?? null) ||
			(game.lastShotResult && game.lastShotResult.id !== shotCamera.resultId)
		) {
			followActiveCamera(cameraControl);
		}
		trackedShot.current = shot?.id ?? null;
		let target = shotCameraTarget(
			shotCamera,
			shot,
			game.lastShotResult,
			game.time,
			game.explosions.effects,
			{
				bottom: camera.position.y - size.height / zoom / 2,
				alpha: game.accumulator / WORM.fixedStep,
			},
			{ worms: game.worms, health: game.healthFeedback }
		);
		if (
			canRetreat(game) &&
			active &&
			(active.velocity.x || active.jumpType || (!shot && !game.lastShotResult))
		) {
			target = active.position;
		} else if (game.match.turnState === 'SETTLING') {
			const affected = aftermathWorm(game, aftermathId.current);
			if (affected) {
				aftermathId.current = affected.id;
				target = affected.position;
			}
		}
		camera.position.x =
			target && !cameraControl.inspecting
				? clampCameraX(
						followCamera(camera.position.x, target.x, Math.min(delta, WORM.maxAccumulatedTime)),
						world.width,
						size.width / zoom
					)
				: advanceCamera(
						cameraControl,
						camera.position.x,
						active,
						input,
						delta,
						world.width,
						size.width / zoom
					);
		if (!cameraControl.inspecting)
			camera.position.y = followCamera(
				camera.position.y,
				target
					? Math.max(
							-world.height * 0.15,
							Math.min(WEAPON.cameraMaxRise, target.y - (size.height / zoom) * 0.1)
						)
					: layout.cameraY,
				Math.min(delta, WORM.maxAccumulatedTime)
			);
		presentation.interpolationAlpha = game.accumulator / WORM.fixedStep;
		presentation.weapon = game.weapon;
		presentation.healthFeedback = game.healthFeedback;
		presentation.activeWormId = game.match.activeWormId;
		if (game.match.turnState === 'MATCH_END' && game.match.endedAt == null)
			game.match.endedAt = game.time;
		presentation.winner = matchOutro(game).announce ? game.match.result : null;
		presentation.shotActive = Boolean(shot) || !canControlWorm(game);
		camera.updateMatrixWorld();
		if (statusRef.current && game.time - lastStatus.current >= 0.2) {
			lastStatus.current = game.time;
			statusRef.current.textContent = active
				? `${active.name} · HP ${active.hp} · ${active.animationState}${game.missing ? ` · Spawn ${game.worms.length}/6` : ''}`
				: t('allDead');
			// DOM-backed diagnostics for browser QA; never a second simulation source of truth.
			if (online) statusRef.current.dataset.online = JSON.stringify(online.diagnostics());
			statusRef.current.dataset.worms = JSON.stringify(
				game.worms.map((worm) => ({
					id: worm.id,
					name: worm.name,
					x: worm.position.x,
					y: worm.position.y,
					hp: worm.hp,
					alive: worm.alive,
					state: worm.animationState,
					facing: worm.facing,
					grounded: worm.grounded,
					jumpType: worm.jumpType,
					knockedBack: worm.knockedBack,
					velocityY: worm.velocity.y,
				}))
			);
			statusRef.current.dataset.equipment = String(
				active && !shot && canControlWorm(game) ? equipmentProgress(active, game.weapon) : 0
			);
			statusRef.current.dataset.turnMarker = String(game.turnMarker);
			statusRef.current.dataset.match = JSON.stringify(game.match);
			statusRef.current.dataset.turnState = game.match.turnState;
			statusRef.current.dataset.turnTimeRemaining = String(game.match.turnTimeRemaining);
			statusRef.current.dataset.turnCursor = String(game.match.turnCursor);
			statusRef.current.dataset.currentTeam = active?.team ?? '';
			statusRef.current.dataset.matchResult = game.match.result ?? '';
			statusRef.current.dataset.livingRed = String(livingTeamWorms(game.worms, 'RED').length);
			statusRef.current.dataset.livingBlue = String(livingTeamWorms(game.worms, 'BLUE').length);
			statusRef.current.dataset.redHp = String(teamCurrentHp(game.worms, 'RED'));
			statusRef.current.dataset.blueHp = String(teamCurrentHp(game.worms, 'BLUE'));
			statusRef.current.dataset.weapon = JSON.stringify(game.weapon);
			statusRef.current.dataset.projectiles = JSON.stringify(game.projectiles);
			statusRef.current.dataset.explosions = JSON.stringify(game.explosions.effects);
			statusRef.current.dataset.cameraMode = target ? (shot ? 'projectile' : 'result') : 'worm';
			statusRef.current.dataset.result = JSON.stringify(game.lastShotResult);
			statusRef.current.dataset.cameraY = String(camera.position.y);
			statusRef.current.dataset.cameraX = String(camera.position.x);
			statusRef.current.dataset.cameraZoom = String(zoom);
			statusRef.current.dataset.simTime = String(game.time);
			statusRef.current.dataset.botPhase = botController(game).phase;
			statusRef.current.dataset.active = game.match.activeWormId ?? '';
			statusRef.current.dataset.waterLevel = String(world.waterLevel);
			statusRef.current.dataset.worldWidth = String(world.width);
			statusRef.current.dataset.worldSeed = String(world.seed);
			statusRef.current.dataset.wind = String(world.wind);
		}
	}, -2);
	return (
		<Suspense fallback={null}>
			{' '}
			<ReadySignal onReady={onReady} />
			<WeaponVisuals game={game} presentation={presentation} world={world} />
			<DrowningVisuals game={game} world={world} />
			<MatchHud
				game={game}
				world={world}
				onExit={onExit}
				playerName={online?.playerName}
				showPing={Boolean(online)}
				ping={onlinePing}
			/>
			<WeaponOverlay game={game} controls={controls} online={online} />
			<PauseMenu
				online={online}
				active={sessionActive}
				game={game}
				world={world}
				mode={mode}
				controls={controls}
				onExit={onExit}
			/>
			<WeaponNotice game={game} />
			{sessionActive && <TouchControls game={game} controls={controls} online={online} />}
			{game.worms.map((worm) => (
				<WormVisual key={worm.id} worm={worm} presentation={presentation} world={world} />
			))}
		</Suspense>
	);
}
