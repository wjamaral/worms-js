import { useFrame, useLoader } from '@react-three/fiber';
import grave from '@src/assets/props/Misc/grave1.png';
import bazookaPose from '@src/assets/props/Worms/wbaz.png';
import wbndlnk from '@src/assets/props/Worms/wbndlnk.png';
import wbndlnkd from '@src/assets/props/Worms/wbndlnkd.png';
import wbndlnku from '@src/assets/props/Worms/wbndlnku.png';
import wbsbaim from '@src/assets/props/Worms/wbsbaim.png';
import wbsbaimd from '@src/assets/props/Worms/wbsbaimd.png';
import wbsbaimu from '@src/assets/props/Worms/wbsbaimu.png';
import wbsbbk2 from '@src/assets/props/Worms/wbsbbk2.png';
import wbsbbk2d from '@src/assets/props/Worms/wbsbbk2d.png';
import wbsbbk2u from '@src/assets/props/Worms/wbsbbk2u.png';
import wbsblnk from '@src/assets/props/Worms/wbsblnk.png';
import wbsblnkd from '@src/assets/props/Worms/wbsblnkd.png';
import wbsblnku from '@src/assets/props/Worms/wbsblnku.png';
import wbsbswn from '@src/assets/props/Worms/wbsbswn.png';
import wbsbswnd from '@src/assets/props/Worms/wbsbswnd.png';
import wbsbswnu from '@src/assets/props/Worms/wbsbswnu.png';
import wpnclnk from '@src/assets/props/Worms/wpnclnk.png';
import wpnclnkd from '@src/assets/props/Worms/wpnclnkd.png';
import wpnclnku from '@src/assets/props/Worms/wpnclnku.png';
import wpnctop from '@src/assets/props/Worms/wpnctop.png';
import wpncup from '@src/assets/props/Worms/wpncup.png';
import sheepPose from '@src/assets/props/Worms/wshpbak.png';
import sheepDownPose from '@src/assets/props/Worms/wshpbakd.png';
import sheepUpPose from '@src/assets/props/Worms/wshpbaku.png';
import grenadePose from '@src/assets/props/Worms/wthrgrnd.png';
import { useEffect, useMemo, useRef } from 'react';
import { type Group, type Mesh, NearestFilter, type ShaderMaterial, TextureLoader } from 'three';
import { equipmentProgress } from '../../Weapon/model/presentation';
import type { WeaponState } from '../../Weapon/model/weapon';
import type { GameWorld } from '../../World/model/world';
import { flightFrame, grenadePoseFrame, spriteFrame } from '../model/animation';
import { WORM } from '../model/config';
import { drowningVisible, drowningY } from '../model/drowning';
import { advanceGrave, createGraveMotion } from '../model/grave';
import type { HealthFeedback } from '../model/healthFeedback';
import { spriteGroundDrop, supportAt } from '../model/support';
import type { Worm } from '../model/worm';
import { SPRITES, spriteName } from './sprites';
import { WormLabel } from './WormLabel';

const meleeSheets = [
	wbsbaim,
	wbsbaimd,
	wbsbaimu,
	wbsblnk,
	wbsblnkd,
	wbsblnku,
	wbsbbk2,
	wbsbbk2d,
	wbsbbk2u,
	wbsbswn,
	wbsbswnd,
	wbsbswnu,
	wpnclnk,
	wpnclnkd,
	wpnclnku,
	wpncup,
	wpnctop,
	wbndlnk,
	wbndlnkd,
	wbndlnku,
];
const names = Object.keys(SPRITES) as (keyof typeof SPRITES)[];
const vertexShader = `
	varying vec2 vUv;
	void main() {
		vUv = uv;
		gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
	}
`;
const fragmentShader = `
	uniform sampler2D uMap;
	uniform float uFrames;
	uniform float uFrame;
	uniform float uFlip;
	uniform float uOpacity;
	uniform float uHurt;
	uniform float uWaterTint;
	varying vec2 vUv;
	void main() {
		float x = uFlip > 0.5 ? 1.0 - vUv.x : vUv.x;
		vec2 uv = vec2(x, (vUv.y + uFrames - 1.0 - uFrame) / uFrames);
		vec4 pixel = texture2D(uMap, uv);
		if (distance(pixel.rgb, vec3(128.0, 128.0, 192.0) / 255.0) < 0.01 || distance(pixel.rgb, vec3(192.0, 192.0, 128.0) / 255.0) < 0.01) discard;
		vec3 color = mix(pixel.rgb, vec3(1.0, 0.3, 0.3), uHurt);
		gl_FragColor = vec4(mix(color, vec3(0.28, 0.34, 0.6), uWaterTint), pixel.a * uOpacity);
	}
`;

/** Sample intact vertical sheets; the original purple palette key is discarded by the shader. */
export type WormPresentation = {
	interpolationAlpha: number;
	weapon?: WeaponState;
	activeWormId?: string | null;
	shotActive?: boolean;
	healthFeedback?: Map<string, HealthFeedback>;
	winner?: import('../../Match/model/match').MatchResult;
};
export function WormVisual({
	worm,
	presentation,
	world,
}: {
	worm: Worm;
	presentation: WormPresentation;
	world: GameWorld;
}) {
	const { terrain } = world;
	const group = useRef<Group>(null);
	const sprite = useRef<Mesh>(null);
	const graveMotion = useRef<ReturnType<typeof createGraveMotion> | null>(null);
	const graveDirty = useRef(true);
	useEffect(
		() =>
			terrain.subscribe(() => {
				graveDirty.current = true;
			}),
		[terrain]
	);

	const material = useRef<ShaderMaterial>(null);
	const bandanaStart = useRef<number | null>(null);
	const textures = useLoader(TextureLoader, [
		...names.map((name) => SPRITES[name].image.src),
		bazookaPose.src,
		grenadePose.src,
		grave.src,
		sheepPose.src,
		sheepDownPose.src,
		sheepUpPose.src,
		...meleeSheets.map((image) => image.src),
	]);
	useMemo(() => {
		for (const texture of textures) {
			texture.magFilter = texture.minFilter = NearestFilter;
			texture.generateMipmaps = false;
			texture.needsUpdate = true;
		}
	}, [textures]);
	const uniforms = useMemo(
		() => ({
			uMap: { value: textures[0] },
			uFrames: { value: 20 },
			uFrame: { value: 0 },
			uFlip: { value: 0 },
			uOpacity: { value: 1 },
			uHurt: { value: 0 },
			uWaterTint: { value: 0 },
		}),
		[textures]
	);

	useFrame((frameState, delta) => {
		if (!group.current || !sprite.current || !material.current) return;
		const alpha = presentation.interpolationAlpha;
		const x = worm.previousPosition.x + (worm.position.x - worm.previousPosition.x) * alpha;
		const y = worm.previousPosition.y + (worm.position.y - worm.previousPosition.y) * alpha;
		const state = worm.animationState;

		const drowning = state === 'drown';
		const drawY = drowning ? drowningY(worm, y) : y;
		const screenBottom =
			frameState.camera.position.y -
			frameState.viewport.getCurrentViewport(frameState.camera).height / 2;
		const graveVisible =
			!worm.alive && !worm.deathPending && !drowning && worm.stateTime >= WORM.deathDuration;
		if (graveVisible) {
			graveMotion.current ??= createGraveMotion(y);
			advanceGrave(
				graveMotion.current,
				terrain,
				x,
				worm.collisionRadius,
				world.waterLevel,
				delta,
				graveDirty.current
			);
			graveDirty.current = false;
		}
		group.current.visible = graveVisible
			? graveMotion.current?.visible === true
			: !drowning || drowningVisible(drawY, screenBottom);
		group.current.position.set(x, graveVisible ? (graveMotion.current?.y ?? y) : drawY, 6);
		const name =
			worm.alive && (presentation.winner === worm.team || presentation.winner === worm.id)
				? 'winner'
				: spriteName(worm);
		const clip = SPRITES[name];
		const frames = clip.image.height / 60;
		const clock = worm.jumpType && !worm.grounded ? worm.jumpTime : worm.stateTime;
		const rawFrame = Math.floor(clock * clip.fps);
		const shader = material.current.uniforms;
		shader.uMap.value = textures[names.indexOf(name)];
		shader.uFrames.value = frames;
		const frame = spriteFrame(rawFrame, frames, clip.playback);
		shader.uFrame.value = name === 'jump' ? frames - 1 - frame : frame;
		const equipped =
			presentation.weapon &&
			presentation.activeWormId === worm.id &&
			!presentation.shotActive &&
			worm.alive &&
			worm.grounded &&
			state === 'idle' &&
			equipmentProgress(worm, presentation.weapon) > 0;
		const carryingSheep = equipped && presentation.weapon?.selectedWeapon === 'sheep';
		const weapon = presentation.weapon;
		const attack = weapon?.melee?.ownerId === worm.id && worm.alive ? weapon.melee : null;
		if (!equipped || weapon?.selectedWeapon !== 'firePunch') bandanaStart.current = null;
		if (
			weapon &&
			(attack ||
				(equipped &&
					(weapon.selectedWeapon === 'firePunch' || weapon.selectedWeapon === 'baseballBat')))
		) {
			const slope =
				(supportAt(terrain, x, y, worm.collisionRadius)?.slope ?? 0) *
				(worm.facing === 'right' ? 1 : -1);
			const variant = slope > Math.PI / 12 ? 2 : slope < -Math.PI / 12 ? 1 : 0;
			const progress = equipmentProgress(worm, weapon);
			const aim = weapon.aimAngle / Math.PI + 0.5;
			let sheet: number, phase: number;
			if (attack?.kind === 'firePunch') {
				if (attack.age < 0.12) {
					sheet = 12 + variant;
					phase = attack.age / 0.12;
				} else if (attack.age < 0.45) {
					sheet = 15;
					phase = (attack.age - 0.12) / 0.33;
				} else {
					sheet = 16;
					phase = (attack.age - 0.45) / 0.35;
				}
			} else if (attack) {
				const swinging = attack.age < 0.18;
				sheet = (swinging ? 9 : 6) + variant;
				phase = swinging ? aim : (attack.age - 0.18) / 0.26;
			} else if (weapon.selectedWeapon === 'firePunch') {
				// The punch link ends crouched. Hold the upright bandana pose until firing.
				bandanaStart.current ??= worm.stateTime;
				sheet = 17 + variant;
				phase = (worm.stateTime - bandanaStart.current) / 0.55;
			} else {
				sheet = (progress < 1 ? 3 : 0) + variant;
				phase = progress < 1 ? progress : aim;
			}
			const count = meleeSheets[sheet].height / 60;
			shader.uMap.value = textures[names.length + 6 + sheet];
			shader.uFrames.value = count;
			shader.uFrame.value = Math.round(Math.min(1, Math.max(0, phase)) * (count - 1));
		} else if (carryingSheep && presentation.weapon) {
			const slope = supportAt(terrain, x, y, worm.collisionRadius)?.slope ?? 0;
			const relativeSlope = slope * (worm.facing === 'right' ? 1 : -1);
			const variant = relativeSlope > Math.PI / 12 ? 2 : relativeSlope < -Math.PI / 12 ? 1 : 0;
			const image = [sheepPose, sheepDownPose, sheepUpPose][variant];
			const frames = image.height / 60;
			shader.uMap.value = textures[names.length + 3 + variant];
			shader.uFrames.value = frames;
			shader.uFrame.value = Math.round(
				(1 - equipmentProgress(worm, presentation.weapon)) * (frames - 1)
			);
		} else if (equipped && presentation.weapon) {
			const bazooka = presentation.weapon.selectedWeapon === 'bazooka';
			const pose = bazooka ? bazookaPose : grenadePose;
			shader.uMap.value = textures[names.length + (bazooka ? 0 : 1)];
			shader.uFrames.value = pose.height / 60;
			shader.uFrame.value = bazooka
				? Math.round((presentation.weapon.aimAngle / Math.PI + 0.5) * (pose.height / 60 - 1))
				: grenadePoseFrame(presentation.weapon.aimAngle, pose.height / 60);
		}
		if (graveVisible) {
			shader.uMap.value = textures[names.length + 2];
			shader.uFrames.value = grave.height / 60;
			shader.uFrame.value = 0;
		}
		// Original artwork faces left; reverse UVs for right-facing gameplay.
		shader.uFlip.value = worm.facing === 'right' ? 1 : 0;
		if (!attack && name === 'flight') {
			shader.uFrame.value = flightFrame(worm.velocity, frames);
			shader.uFlip.value = worm.velocity.x > 0 ? 1 : 0;
		}
		shader.uOpacity.value = 1;
		shader.uWaterTint.value = drowning || graveMotion.current?.sinking ? 0.4 : 0;
		shader.uHurt.value = state === 'hurt' ? (Math.sin(worm.stateTime * 40) + 1) * 0.25 : 0;
		const drop = worm.grounded ? spriteGroundDrop(terrain, x, y, worm.collisionRadius) : 0;
		const scaleY =
			state === 'land' ? 0.9 + Math.min(1, worm.stateTime / WORM.landDuration) * 0.1 : 1;
		// Row 42 is the fixed foot baseline in idle/walk/land; keep it anchored during squash.
		sprite.current.position.y = (graveVisible ? 2 : 13 * scaleY) - worm.collisionRadius - drop;
		const drawScale =
			equipped && presentation.weapon
				? 0.9 + 0.1 * equipmentProgress(worm, presentation.weapon)
				: 1;
		sprite.current.scale.set(drawScale, scaleY * drawScale, 1);
	});
	return (
		<group ref={group}>
			<mesh ref={sprite} position={[0, 5, 0]}>
				<planeGeometry args={[60, 60]} />
				<shaderMaterial
					ref={material}
					uniforms={uniforms}
					vertexShader={vertexShader}
					fragmentShader={fragmentShader}
					transparent
					depthWrite={false}
					toneMapped={false}
				/>
			</mesh>
			<WormLabel worm={worm} feedback={presentation.healthFeedback?.get(worm.id)} />
		</group>
	);
}
