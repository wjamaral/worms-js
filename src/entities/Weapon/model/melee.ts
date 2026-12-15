import type { GameWorld } from '../../World/model/world';
import { damageWorm } from '../../Worm/model/damage';
import type { Worm } from '../../Worm/model/worm';

export function startMelee(owner: Worm, kind: 'baseballBat' | 'firePunch', angle: number) {
	return {
		ownerId: owner.id,
		kind,
		angle,
		age: 0,
		sign: owner.facing === 'right' ? 1 : -1,
		hit: [] as string[],
	};
}
export type MeleeAttack = ReturnType<typeof startMelee>;
export function stepMelee(attack: MeleeAttack, worms: Worm[], world: GameWorld, dt: number) {
	const owner = worms.find((w) => w.id === attack.ownerId);
	if (!owner?.alive) return null;
	const punch = attack.kind === 'firePunch';
	const { sign, angle, age } = attack;
	attack.age += dt;
	if (punch && age === 0) {
		owner.grounded = false;
		owner.impulsePending = true;
		owner.jumpType = null;
		owner.velocity.x = 0;
		owner.velocity.y = 190;
	}
	const { x, y } = owner.position;
	const rising = punch && owner.velocity.y > 0;
	if (rising) world.terrain.destroyCircle(x, y + 10, 11);
	if (rising || (!punch && age === 0)) {
		for (const target of worms) {
			if (!target.alive || target === owner || attack.hit.includes(target.id)) continue;
			const dx = (target.position.x - x) * sign,
				dy = target.position.y - y;
			if (
				punch
					? dx < -7 || dx > 22 || dy < -10 || dy > 24
					: dx < 0 || Math.hypot(dx, dy) > 32 || Math.abs(dy) > 19
			)
				continue;
			if (!punch) {
				const distance = Math.hypot(dx, dy);
				let blocked = false;
				for (let i = 1; i < distance; i++)
					if (world.terrain.isSolid(x + (sign * dx * i) / distance, y + (dy * i) / distance)) {
						blocked = true;
						break;
					}
				if (blocked) continue;
			}
			attack.hit.push(target.id);
			damageWorm(target, 30);
			target.grounded = false;
			target.impulsePending = true;
			target.knockedBack = true;
			target.blastFallProtected = true;
			target.jumpType = null;
			target.highJumpStartedAt = -Infinity;
			target.velocity.x = sign * (punch ? 155 : 460 * Math.cos(angle));
			target.velocity.y = punch ? 260 : 460 * Math.sin(angle);
		}
	}
	return attack.age >= (punch ? 0.8 : 0.44) ? null : attack;
}
