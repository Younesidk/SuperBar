import { mount, tick } from 'svelte';
import '../app.css';
import './control.css';
import { app } from '$lib/state.svelte';
import { wearRemembered } from '$lib/theme';
import { worn } from '../themes/worn.svelte';
import Control from './Control.svelte';

wearRemembered();
await app.start();
await worn.start();
mount(Control, { target: document.querySelector('#control')! });
await tick();
// Rust shows the window on `ready`: nobody should see the letters change.
await document.fonts.ready;
await tick();
app.backend.ready();
