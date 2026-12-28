/* The homepage's real hangar in 3D, on a page of its own: a picture until it is wanted, then the recorded tow.
   mountHangarView(root, playNow) - root holds the picture, a [data-view] element to draw in and a [data-play] button.
   playNow: the visitor asked for it, so it plays even where motion is reduced. */
import { createRealHangar } from './real-hangar.js?v=20261228-53';

export async function mountHangarView(root, playNow) {
    const view = root.querySelector('[data-view]'), play = root.querySelector('[data-play]'), launch = root.querySelector('[data-tracking-launch]');
    const still = Object.assign(document.createElement('img'), { className: 'realhangar_still', alt: '' });
    const showStill = lost => {
        if (lost) still.src = new URL('./real/still.jpg?v=20261228-53', import.meta.url).href;
        for (const node of [root, view]) node.classList.toggle('is-still', lost);
    };
    let hangar;
    try {
        hangar = await createRealHangar(view, root, showStill, { aside: false });
        view.append(still);
        hangar.load();
    } catch (error) {
        console.warn('3D hangar unavailable:', error);
        view.replaceChildren(still);
        showStill(true);
        hangar = { show(amount) { view.style.opacity = amount; } };
    }
    if (playNow && play.dataset.action === 'play') play.click();
    const focused = document.activeElement === launch;
    root.classList.add('is-live');
    if (focused) play.focus();
    // It only plays and draws while it is on the screen.
    new IntersectionObserver(([entry]) => hangar.show(entry.isIntersecting ? 1 : 0, true), { threshold: 0.25 }).observe(root);
}
