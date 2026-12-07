import { WEAPON_ORDER, WEAPON_SHORTCUTS, type WeaponType } from '@entities/Weapon/model/weapon';
import { Html } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useI18n } from '@shared/i18n';
import { viewportScale } from '@shared/lib/viewport';
import bazooka from '@src/assets/props/Weapon Icons/bazooka.1.png';
import grenade from '@src/assets/props/Weapon Icons/grenade.1.png';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { OnlineMatch } from '../../../shared/realtime/onlineMatch';
import type { GameplayControls } from '../model/controls';
import { cancelGameInput, type Game } from '../model/simulation';
import { canOpenWeaponMenu, startPreparedTurn } from '../model/turns';
import { MenuCursor } from './MenuCursor';
import styles from './WeaponOverlay.module.css';

const CELL = 28,
	WIDTH = 60,
	HEIGHT = CELL * WEAPON_ORDER.length + 18;
export function WeaponOverlay({
	game,
	controls,
	online,
}: {
	game: Game;
	controls: GameplayControls;
	online?: OnlineMatch;
}) {
	const { t } = useI18n();
	const { gl, size } = useThree();
	const unit = viewportScale(size.width, size.height);
	const [open, setOpen] = useState(false);
	const [hover, setHover] = useState<WeaponType>('bazooka');
	const menuRef = useRef<HTMLDivElement>(null);
	const [cursorPosition, setCursorPosition] = useState({ x: 8, y: 8 });
	const cursor = useRef({ x: 8, y: 8 });
	const close = useCallback(() => {
		setOpen(false);
		delete gl.domElement.dataset.weaponMenu;
		if (document.pointerLockElement === gl.domElement) document.exitPointerLock();
		controls.clear();
		if (online) online.neutralize();
		else cancelGameInput(game);
	}, [gl, controls, game, online]);
	const select = useCallback(
		(weapon: WeaponType) => {
			if (!canOpenWeaponMenu(game) || (online && (!online.canSubmit || online.menuOpen))) {
				close();
				return;
			}
			close();
			if (online) online.propose({ moveDirection: 0, commands: [weapon] });
			else game.pendingCommands.push(weapon);
		},
		[close, game, online]
	);
	useEffect(() => {
		const canvas = gl.domElement;
		const scale = () => viewportScale(window.innerWidth, window.innerHeight);
		const paint = () => {
			const c = cursor.current;
			setCursorPosition({ ...c });
			const weapon = WEAPON_ORDER[Math.floor(c.y / (CELL * scale()))];
			if (weapon) setHover(weapon);
		};
		const toggle = (e: MouseEvent) => {
			if (e.button !== 2) return;
			if (!canOpenWeaponMenu(game) || (online && (!online.canSubmit || online.menuOpen))) {
				if (e.target === canvas) e.preventDefault();
				return;
			}
			if (canvas.dataset.weaponMenu) {
				e.preventDefault();
				close();
				return;
			}
			if (e.target !== canvas) return;
			e.preventDefault();
			if (!online) startPreparedTurn(game, true);
			controls.clear();
			if (online) online.neutralize();
			else cancelGameInput(game);
			cursor.current = { x: 8, y: 8 };
			paint();
			canvas.dataset.weaponMenu = 'open';
			setOpen(true);
			delete canvas.dataset.pointerLockError;
			canvas.requestPointerLock()?.catch((error: Error) => {
				canvas.dataset.pointerLockError = error.message;
			});
		};
		const move = (e: MouseEvent) => {
			if (!canvas.dataset.weaponMenu || !menuRef.current) return;
			const b = menuRef.current.getBoundingClientRect(),
				c = cursor.current;
			const locked = document.pointerLockElement === canvas;
			const unit = scale();
			c.x = Math.max(
				0,
				Math.min((WIDTH - 5) * unit, locked ? c.x + e.movementX : e.clientX - b.left - 2 * unit)
			);
			c.y = Math.max(
				0,
				Math.min((HEIGHT - 5) * unit, locked ? c.y + e.movementY : e.clientY - b.top - 2 * unit)
			);
			paint();
		};
		const choose = (e: PointerEvent) => {
			if (!canvas.dataset.weaponMenu || e.button !== 0) return;
			if (document.pointerLockElement !== canvas && menuRef.current?.contains(e.target as Node))
				return;
			e.preventDefault();
			e.stopImmediatePropagation();
			const weapon = WEAPON_ORDER[Math.floor(cursor.current.y / (CELL * scale()))];
			if (weapon) select(weapon);
		};
		const key = (e: KeyboardEvent) => {
			if (!canvas.dataset.weaponMenu) return;
			if (e.code === 'Escape') {
				close();
				return;
			}
			const weapon = WEAPON_SHORTCUTS[e.code as keyof typeof WEAPON_SHORTCUTS];
			if (weapon) select(weapon);
			else if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
				const row = Math.min(
					WEAPON_ORDER.length - 1,
					Math.floor(cursor.current.y / (CELL * scale()))
				);
				const next =
					(row + (e.code === 'ArrowDown' ? 1 : -1) + WEAPON_ORDER.length) % WEAPON_ORDER.length;
				cursor.current.y = (next + 0.5) * CELL * scale();
				paint();
			} else if (e.code === 'Enter') {
				const current = WEAPON_ORDER[Math.floor(cursor.current.y / (CELL * scale()))];
				if (current) select(current);
			}
			e.preventDefault();
			e.stopImmediatePropagation();
		};
		const lockChanged = () => {
			if (!document.pointerLockElement && canvas.dataset.weaponMenu) close();
		};
		const visibility = () => {
			if (document.hidden) close();
		};
		const suppressContext = (e: MouseEvent) => {
			if (e.target === canvas || menuRef.current?.contains(e.target as Node)) e.preventDefault();
		};
		window.addEventListener('mousedown', toggle, true);
		window.addEventListener('contextmenu', suppressContext);
		window.addEventListener('mousemove', move);
		window.addEventListener('pointerdown', choose, true);
		window.addEventListener('keydown', key, true);
		window.addEventListener('blur', close);
		document.addEventListener('pointerlockchange', lockChanged);
		document.addEventListener('visibilitychange', visibility);
		return () => {
			window.removeEventListener('mousedown', toggle, true);
			window.removeEventListener('contextmenu', suppressContext);
			window.removeEventListener('mousemove', move);
			window.removeEventListener('pointerdown', choose, true);
			window.removeEventListener('keydown', key, true);
			window.removeEventListener('blur', close);
			document.removeEventListener('pointerlockchange', lockChanged);
			document.removeEventListener('visibilitychange', visibility);
			if (document.pointerLockElement === canvas) document.exitPointerLock();
			delete canvas.dataset.weaponMenu;
		};
	}, [gl, game, controls, close, select, online]);
	useFrame(() => {
		if (
			gl.domElement.dataset.weaponMenu &&
			(!canOpenWeaponMenu(game) || (online && (!online.canSubmit || online.menuOpen)))
		)
			close();
	});
	return (
		<Html
			fullscreen
			calculatePosition={(_, __, size) => [size.width / 2, size.height / 2]}
			zIndexRange={[30, 30]}
			style={{ pointerEvents: 'none' }}
		>
			<div
				ref={menuRef}
				className={styles.menu}
				style={{ height: HEIGHT * unit }}
				data-open={open}
				role='menu'
				aria-label={t('weapons')}
				aria-hidden={!open}
				inert={!open}
			>
				{Object.entries(WEAPON_SHORTCUTS).map(([key, weapon]) => (
					<div className={styles.row} key={weapon} data-hovered={hover === weapon}>
						<button
							type='button'
							role='menuitemradio'
							aria-checked={game.weapon.selectedWeapon === weapon}
							aria-label={`${key} — ${t(weapon)}`}
							onClick={() => select(weapon)}
						>
							{key}
						</button>
						<button
							type='button'
							role='menuitemradio'
							aria-checked={game.weapon.selectedWeapon === weapon}
							aria-label={t(weapon)}
							onClick={() => select(weapon)}
						>
							{weapon === 'sheep' ? (
								<span className={styles.sheepIcon} aria-hidden='true'>
									🐑
								</span>
							) : (
								// biome-ignore lint/performance/noImgElement: Bundled icon shown at native size.
								<img
									src={(weapon === 'bazooka' ? bazooka : grenade).src}
									width={28}
									height={28}
									alt=''
								/>
							)}
						</button>
					</div>
				))}
				<output className={styles.name} aria-label={t('hoveredWeapon')}>
					{t(hover)}
				</output>
				{open && <MenuCursor x={cursorPosition.x + 2 * unit} y={cursorPosition.y + 2 * unit} />}
			</div>
		</Html>
	);
}
