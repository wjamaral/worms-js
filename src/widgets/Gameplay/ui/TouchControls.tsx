import { Html } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useI18n } from '@shared/i18n';
import { type PointerEvent, useEffect, useRef, useState } from 'react';
import { isBotTurn } from '../../../entities/Bot/model/controller';
import { WEAPON } from '../../../entities/Weapon/model/config';
import { WEAPON_SHORTCUTS } from '../../../entities/Weapon/model/weapon';
import type { OnlineMatch } from '../../../shared/realtime/onlineMatch';
import type { GameplayControls } from '../model/controls';
import type { Game } from '../model/simulation';
import { canControlWorm, canDetonateSheep, canPrepareTurn, canRetreat } from '../model/turns';
import styles from './TouchControls.module.css';

function PressButton({
	code,
	label,
	text,
	enabled,
	controls,
	fire = false,
}: {
	code: string;
	label: string;
	text: string;
	enabled: boolean;
	controls: GameplayControls;
	fire?: boolean;
}) {
	const pointer = useRef<number | null>(null);
	const [pressed, setPressed] = useState(false);
	useEffect(() => () => controls.cancelPress(code), [controls, code]);
	const end = (event: PointerEvent<HTMLButtonElement>, cancelled: boolean) => {
		if (pointer.current !== event.pointerId) return;
		pointer.current = null;
		setPressed(false);
		if (cancelled) controls.cancelPress(code);
		else controls.release(code);
	};
	return (
		<button
			type='button'
			className={fire ? styles.fire : undefined}
			aria-label={label}
			data-pressed={pressed || undefined}
			disabled={!enabled}
			onPointerDown={(event) => {
				if (event.button !== 0 || pointer.current !== null) return;
				event.preventDefault();
				pointer.current = event.pointerId;
				event.currentTarget.setPointerCapture(event.pointerId);
				setPressed(true);
				controls.press(code);
			}}
			onPointerUp={(event) => end(event, false)}
			onPointerCancel={(event) => end(event, true)}
			onLostPointerCapture={(event) => end(event, true)}
			onClick={(event) => {
				if (event.detail !== 0) return;
				controls.press(code);
				controls.release(code);
			}}
		>
			{text}
		</button>
	);
}

export function TouchControls({
	game,
	controls,
	online,
}: {
	game: Game;
	controls: GameplayControls;
	online?: OnlineMatch;
}) {
	const { t } = useI18n();
	const canvas = useThree((state) => state.gl.domElement);
	const [touch, setTouch] = useState(false);
	const [menu, setMenu] = useState<'weapon' | 'fuse'>();
	const [state, setState] = useState({
		enabled: false,
		hidden: false,
		weapon: game.weapon.selectedWeapon,
		detonating: false,
		retreating: false,
		fuse: 3,
	});
	const snapshot = useRef(state);
	useEffect(() => {
		const query = window.matchMedia('(any-pointer: coarse)');
		const change = () => setTouch(query.matches);
		change();
		query.addEventListener('change', change);
		return () => query.removeEventListener('change', change);
	}, []);
	useFrame(() => {
		if (!touch) return;
		const hidden =
			game.paused ||
			!!online?.menuOpen ||
			!!canvas.dataset.weaponMenu ||
			game.match.turnState === 'MATCH_END';
		const available = !hidden && (online ? online.canSubmit : !isBotTurn(game));
		const enabled = available && (canControlWorm(game) || canPrepareTurn(game));
		const retreating = available && canRetreat(game);
		const detonating = available && canDetonateSheep(game);
		const weapon = game.weapon.selectedWeapon;
		const fuse =
			weapon === 'sheep'
				? (game.weapon.sheepFuse ?? WEAPON.sheep.defaultFuse)
				: game.weapon.grenadeFuse;
		const previous = snapshot.current;
		if (
			previous.enabled === enabled &&
			previous.retreating === retreating &&
			previous.hidden === hidden &&
			previous.weapon === weapon &&
			previous.fuse === fuse &&
			previous.detonating === detonating
		)
			return;
		const next = { enabled, hidden, weapon, fuse, detonating, retreating };
		snapshot.current = next;
		setState(next);
		if (!enabled || (weapon !== 'sheep' && weapon !== 'grenade'))
			setMenu((current) => (enabled && current === 'weapon' ? current : undefined));
	});
	if (!touch || state.hidden) return null;
	const { enabled, detonating } = state;
	const fuseLabel = t(state.weapon === 'sheep' ? 'sheepFuse' : 'fuse');
	const fireLabel = detonating
		? 'detonateSheep'
		: state.weapon === 'sheep'
			? 'releaseSheep'
			: 'fireButton';
	const select = (code: string) => {
		controls.press(code);
		controls.release(code);
		setMenu(undefined);
	};
	return (
		<Html
			fullscreen
			calculatePosition={(_, __, size) => [size.width / 2, size.height / 2]}
			zIndexRange={[29, 29]}
			style={{ pointerEvents: 'none' }}
		>
			<section aria-label={t('touchControls')} data-touch-controls className={styles.panel}>
				<div className={styles.direction}>
					<div className={styles.aim}>
						<PressButton
							code='ArrowUp'
							text='↑'
							label={t('aimUp')}
							enabled={enabled}
							controls={controls}
						/>
						<PressButton
							code='ArrowDown'
							text='↓'
							label={t('aimDown')}
							enabled={enabled}
							controls={controls}
						/>
					</div>
					<div className={styles.move}>
						<PressButton
							code='ArrowLeft'
							text='←'
							label={t('moveLeft')}
							enabled={enabled || state.retreating}
							controls={controls}
						/>
						<PressButton
							code='ArrowRight'
							text='→'
							label={t('moveRight')}
							enabled={enabled || state.retreating}
							controls={controls}
						/>
					</div>
				</div>
				<div className={styles.actions}>
					{enabled && menu === 'weapon' && (
						<fieldset aria-label={t('weaponMenu')} className={styles.choices}>
							{Object.entries(WEAPON_SHORTCUTS).map(([key, weapon]) => (
								<button key={key} type='button' onClick={() => select(key)}>
									{t(weapon)}
								</button>
							))}
						</fieldset>
					)}
					{enabled &&
						menu === 'fuse' &&
						(state.weapon === 'sheep' || state.weapon === 'grenade') && (
							<fieldset aria-label={fuseLabel} className={styles.choices}>
								{[1, 2, 3, 4, 5].map((seconds) => (
									<button
										type='button'
										key={seconds}
										aria-pressed={state.fuse === seconds}
										onClick={() => select(`Digit${seconds}`)}
									>
										{seconds}s
									</button>
								))}
							</fieldset>
						)}
					<div className={styles.actionRow}>
						<button
							type='button'
							disabled={!enabled}
							aria-expanded={menu === 'weapon'}
							onClick={() => setMenu(menu === 'weapon' ? undefined : 'weapon')}
						>
							{t('weapons')}
						</button>
						{(state.weapon === 'sheep' || state.weapon === 'grenade') && (
							<button
								type='button'
								disabled={!enabled}
								aria-expanded={menu === 'fuse'}
								aria-label={fuseLabel}
								onClick={() => setMenu(menu === 'fuse' ? undefined : 'fuse')}
							>
								{t('fuseButton')} {state.fuse}s
							</button>
						)}
					</div>
					<div className={styles.actionRow}>
						<PressButton
							code='Enter'
							text='↗'
							label={t('jump')}
							enabled={enabled || state.retreating}
							controls={controls}
						/>
						<PressButton
							code='Backspace'
							text='⇈'
							label={t('highJump')}
							enabled={enabled || state.retreating}
							controls={controls}
						/>
						<PressButton
							code='Space'
							text={t(fireLabel)}
							label={t(fireLabel === 'fireButton' ? 'touchFire' : fireLabel)}
							enabled={enabled || detonating}
							controls={controls}
							fire
						/>
					</div>
				</div>
			</section>
		</Html>
	);
}
