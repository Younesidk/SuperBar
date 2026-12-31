import '../src/app.css';
import './playground.css';
import { mount } from 'svelte';
import { app } from '$lib/state.svelte';
import Playground from './Playground.svelte';

await app.start();
mount(Playground, { target: document.body });
