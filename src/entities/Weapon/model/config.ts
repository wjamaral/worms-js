const BASE_BLAST_DAMAGE = 50;

function weaponBlast(maxDamage: number, knockback: number) {
	const scale = maxDamage / BASE_BLAST_DAMAGE;
	return { radius: 75 * scale, terrainRadius: 42 * scale, maxDamage, knockback };
}

/** World units are pixels, seconds and radians. All gameplay tuning lives here. */
export const WEAPON = {
	aimMin: -Math.PI / 2,
	aimMax: Math.PI / 2,
	aimSpeed: 1.4,
	defaultAim: Math.PI / 4,
	chargeDuration: 1.4,
	windAcceleration: 480,
	maxMotionStep: 0.75,
	maxLifetime: 15,
	worldMargin: 400,
	verticalWorldMargin: 1200,
	cameraMaxRise: 1200,
	launchGap: 2,
	collisionSkin: 0.02,
	waterSkin: 0.1,
	restProbe: 0.15,
	restNormalMin: 0.15,
	submergedHorizontalRetention: 0.3,
	submergedVerticalRetention: 0.6,
	fuseEpsilon: 1e-9,
	bazooka: { radius: 3, minSpeed: 100, maxSpeed: 1100, gravity: 1000 },
	grenade: {
		radius: 4,
		minSpeed: 80,
		maxSpeed: 850,
		gravity: 900,
		restitution: 0.52,
		tangentRetention: 0.78,
		settleSpeed: 24,
		groundRetentionPerSecond: 0.03,
		submergedMinSpeed: 35,
	},
	sheep: {
		radius: 8,
		speed: 165,
		gravity: 800,
		minHopSpeed: 145,
		maxHopSpeed: 285,
		fuseDelay: 1,
		defaultFuse: 5,
		windAcceleration: 35,
		maxWindSpeed: 35,
		blast: weaponBlast(75, 405),
	},
	skip: {
		minSpeed: 230,
		maxVerticalRatio: 0.28,
		horizontalRetention: 0.78,
		verticalRetention: 0.6,
		minLift: 35,
		maxCount: 2,
		submergedLifetime: 3,
	},
	blast: weaponBlast(BASE_BLAST_DAMAGE, 390),
	death: { radius: 38, terrainRadius: 22, maxDamage: 30, knockback: 190 },
	fxDuration: 0.85,
	equipDelay: 0.25,
	equipDuration: 0.18,
	reticleDistance: 90,
} as const;
