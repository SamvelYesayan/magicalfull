
// Order matters: render the cards first, then everything that reads the DOM.
import './modules/render.js';
import './modules/terminal.js';
import './modules/reveal.js';
import './modules/menu.js';
import './modules/i18n.js';
import './modules/motion.js';
// Sales platform on the home page: featured projects, packages, offers and order CTAs (src/sales/home-sections.js).
import './sales/home-sections.js';

// Christmas Mode: downloads the seasonal layer only while it is switched on in the admin panel (src/christmas/boot.js).
import { startChristmas } from './christmas/boot.js';
startChristmas('home');
