import cursorArt from '@widgets/MainMenu/assets/cursor.png';
import { useEffect, useState } from 'react';

/** Pointer lock hides the system cursor, so the game menu draws the same icon at its virtual pointer. */
export function MenuCursor({ x, y }: { x: number; y: number }) {
	const [locked, setLocked] = useState(false);
	useEffect(() => {
		const update = () => setLocked(document.pointerLockElement !== null);
		update();
		document.addEventListener('pointerlockchange', update);
		return () => document.removeEventListener('pointerlockchange', update);
	}, []);
	if (!locked) return null;
	return (
		// biome-ignore lint/performance/noImgElement: The icon renders at its native cursor size.
		<img
			src={cursorArt.src}
			width={38}
			height={48}
			alt=''
			aria-hidden='true'
			data-game-menu-cursor
			style={{
				position: 'absolute',
				left: x - 1,
				top: y,
				pointerEvents: 'none',
				imageRendering: 'pixelated',
				zIndex: 3,
			}}
		/>
	);
}
