import type { Worm } from '../../Worm/model/worm';
import { WEAPON } from './config';

export const WEAPON_SHORTCUTS = {
	F1: 'bazooka',
	F2: 'grenade',
	F4: 'firePunch',
	F5: 'sheep',
	F7: 'baseballBat',
} as const;
export type WeaponType = (typeof WEAPON_SHORTCUTS)[keyof typeof WEAPON_SHORTCUTS];
// Keep the existing Q cycle before the new melee weapons.
export const WEAPON_ORDER: WeaponType[] = [
	'bazooka',
	'grenade',
	'sheep',
	'firePunch',
	'baseballBat',
];

export type WeaponCommand =
	| 'aimUp'
	| 'aimDown'
	| 'chargeStart'
	| 'fire'
	| 'cancelCharge'
	| WeaponType
	| 'fuse1'
	| 'fuse2'
	| 'fuse3'
	| 'fuse4'
	| 'fuse5';
export function createWeaponState() {
	return {
		melee: null as import('./melee').MeleeAttack | null,
		selectedWeapon: 'bazooka' as WeaponType,
		aimAngle: WEAPON.defaultAim as number,
		charge: 0,
		isCharging: false,
		grenadeFuse: 3,
		sheepFuse: undefined as number | undefined,
		shooterId: null as string | null,
	};
}
export type WeaponState = ReturnType<typeof createWeaponState>;
export function aimDirection(worm: Worm, angle: number) {
	return { x: (worm.facing === 'right' ? 1 : -1) * Math.cos(angle), y: Math.sin(angle) };
}
export function cancelCharge(state: WeaponState) {
	state.charge = 0;
	state.isCharging = false;
	state.shooterId = null;
}
export function updateAim(state: WeaponState, direction: number, dt: number) {
	if (state.selectedWeapon === 'firePunch') return;
	state.aimAngle = Math.max(
		WEAPON.aimMin,
		Math.min(WEAPON.aimMax, state.aimAngle + direction * WEAPON.aimSpeed * dt)
	);
}
