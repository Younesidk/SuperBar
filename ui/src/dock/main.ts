import { mount, tick } from 'svelte';
import '../app.css';
import './dock.css';
import { app } from '$lib/state.svelte';
import { wearRemembered } from '$lib/theme';
import { worn } from '../themes/worn.svelte';
import Dock from './Dock.svelte';

wearRemembered();
await app.start();
await worn.start();
mount(Dock, { target: document.querySelector('#dock')! });
await tick();
// Text measured in a fallback font would be laid out twice.
await document.fonts.ready;
await tick();
app.backend.dock({ type: 'ready' });
