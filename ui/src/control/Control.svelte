<script lang="ts">
  import { tick } from 'svelte';
  import Icon from '$design/Icon.svelte';
  import { reducedMotion } from '$design/motion';
  import { app } from '$lib/state.svelte';
  import { wear } from '$lib/theme';
  import { trouble } from './change.svelte';
  import { deskColours, look } from './look.svelte';
  import { settle } from './parts/settle';
  import { sectionAt, sections, type Section } from './sections';

  $effect.pre(() => {
    const now = look.now;
    if (!now) return;
    wear(now);
    for (const [name, value] of Object.entries(deskColours(look.wallpaper, now.mode)))
      document.documentElement.style.setProperty(name, value);
  });

  let section = $state.raw(sectionAt(location.hash));
  const at = $derived(sections.indexOf(section));
  let tabs: HTMLElement;
  let scroller: HTMLElement;
  /** Which way the next page comes in: from the side its tab is on. */
  let from = 1;

  function show(next: Section) {
    if (next === section) return;
    from = Math.sign(sections.indexOf(next) - at);
    section = next;
    trouble.text = null;
    // Rust opens a section by setting the hash. The hash has to say where we are, or asking for the section it
    // already names would change nothing.
    history.replaceState(null, '', `#${next.id}`);
    scroller.scrollTo(0, 0);
  }

  function key(event: KeyboardEvent) {
    const last = sections.length - 1;
    const to = { ArrowRight: at === last ? 0 : at + 1, ArrowLeft: at === 0 ? last : at - 1, Home: 0, End: last }[event.key];
    if (to === undefined || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    show(sections[to]!);
    void tick().then(() => tabs.querySelector<HTMLElement>('[aria-selected=true]')?.focus());
  }

  function arrive(_: Element) {
    const still = reducedMotion();
    return {
      duration: still ? 120 : 180,
      css: (t: number) => `opacity: ${t}${still ? '' : `; transform: translateX(${(from * 18 * (1 - t) ** 3).toFixed(2)}px)`}`,
    };
  }
</script>

<svelte:window onhashchange={() => show(sectionAt(location.hash))} onresize={settle} oncontextmenu={(event) => event.preventDefault()} />

<div class="drawer">
  <div
    class="tabs"
    role="tablist"
    aria-label="Control Center"
    tabindex="-1"
    bind:this={tabs}
    onkeydown={key}
    style:--at={at}
    style:--count={sections.length}
  >
    <i class="front" aria-hidden="true"></i>
    {#each sections as entry (entry.id)}
      <button
        role="tab"
        id="tab-{entry.id}"
        aria-selected={entry === section}
        aria-controls="page"
        tabindex={entry === section ? 0 : -1}
        onclick={() => show(entry)}
      >
        <span class="glyph"><Icon name={entry.icon} size={20} /></span>
        <span>{entry.name}</span>
      </button>
    {/each}
  </div>

  <main class={['sheet', { flush: at === 0 }]}>
    <div class="paper">
      <div class="scroll" id="page" role="tabpanel" tabindex="-1" aria-labelledby="tab-{section.id}" bind:this={scroller}>
        {#if app.settings}
          {#key section}
            {const Page = $derived(section.page)}
            <div class="page" in:arrive>
              <h1 class="unseen">{section.name}</h1>
              <Page />
            </div>
          {/key}
        {/if}
      </div>
    </div>
    <div class="trouble" role="status">
      {#if trouble.text}
        <p>
          <Icon name="warning" size={20} /><span>{trouble.text}</span>
          <button aria-label="Close this message" onclick={() => (trouble.text = null)}><Icon name="close" size={18} /></button>
        </p>
      {/if}
    </div>
  </main>
</div>

<style>
  .drawer {
    display: flex;
    flex-direction: column;
    height: 100%;
    padding: 0 14px;
    background: var(--seat);
  }

  /* ---- the tabs: what is behind grows out of the coloured sheet, what is in front out of this one ---- */
  .tabs {
    --gap: 6px;
    --clear: 30px;
    position: relative;
    display: grid;
    flex: none;
    width: 100%;
    max-width: 912px;
    /* Clear of the sheet's cut corner. */
    padding: 14px var(--clear) 0 0;
    margin: 0 auto;
    gap: var(--gap);
    grid-template-columns: repeat(var(--count), 1fr);
  }

  .tabs button,
  .front::before,
  .front::after {
    border-radius: 4px 14px 0 0;
    corner-top-right-shape: bevel;
  }

  .tabs button {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 41px;
    margin-top: 6px;
    gap: 9px;
    background: var(--seat-level);
    color: var(--ink-soft);
    font: 500 15px/20px var(--font-ui);
    transition: transform var(--spring-nudge);
  }

  .tabs button:not([aria-selected='true']):hover {
    color: var(--ink);
    transform: translateY(-3px);
  }

  .tabs button[aria-selected='true'] {
    z-index: 1;
    background: none;
    color: var(--ink);
  }

  .tabs button:focus-visible {
    outline-offset: -5px;
  }

  .front {
    position: absolute;
    top: 14px;
    /* Down over the edge of the sheet, and a pixel into it. */
    bottom: -6px;
    left: 0;
    z-index: 1;
    width: calc((100% - var(--clear) - (var(--count) - 1) * var(--gap)) / var(--count));
    transform: translateX(calc(var(--at) * (100% + var(--gap))));
    transition: transform var(--spring-slide);
  }

  .front::before {
    position: absolute;
    inset: 0 0 auto;
    height: 30px;
    background: var(--accent);
    content: '';
  }

  .front::after {
    position: absolute;
    inset: 5px 0 0;
    background: var(--surface);
    content: '';
  }

  /* ---- the sheet ---- */
  .sheet {
    position: relative;
    flex: 1;
    min-height: 0;
    padding-top: 5px;
  }

  .sheet,
  .paper {
    border-radius: 4px 18px 0 0;
    corner-top-right-shape: bevel;
  }

  /* The first tab and the sheet share their left edge. */
  .flush,
  .flush .paper {
    border-top-left-radius: 0;
  }

  .sheet {
    background: var(--accent-soft);
  }

  .paper {
    height: 100%;
    /* The scroll bar starts below the cut corner instead of running through it. */
    padding-top: 18px;
    background: var(--surface);
  }

  .scroll {
    height: 100%;
    overflow: hidden auto;
    scrollbar-gutter: stable both-edges;
  }

  /* The islands on show take their time to leave and keep their page alive meanwhile. It must not stand above the next one. */
  .scroll > :global(.page:has(+ .page)) {
    display: none;
  }

  .page {
    max-width: var(--page);
    padding: 6px var(--inset) 40px;
    margin: 0 auto;
  }

  .trouble p {
    position: absolute;
    right: 24px;
    bottom: 16px;
    left: 24px;
    display: flex;
    align-items: center;
    max-width: 560px;
    padding: 6px 6px 6px 16px;
    margin: 0 auto;
    border-radius: 4px;
    background: var(--surface-raised);
    box-shadow: 0 -5px 0 var(--seat-warm), var(--elevation);
    gap: 12px;
  }

  .trouble span {
    flex: 1;
  }

  .trouble p > :global(svg) {
    color: var(--warn);
  }

  .trouble button {
    display: grid;
    width: 36px;
    height: 36px;
    border-radius: 3px;
    place-items: center;
  }

  .trouble button:hover {
    background: var(--seat);
  }

  @media (width >= 1240px) {
    /*
     * As wide as a tab is, however wide the drawer, and from the left like in a real one. The glyph of the first one
     * stands right above the edge of the page.
     */
    .tabs {
      --tab: 186px;

      width: calc(var(--count) * (var(--tab) + var(--gap)) - var(--gap) + var(--clear));
      margin: 0 0 0 max(0px, (100% - var(--page) - 28px) / 2);
    }

    .page {
      padding-top: 14px;
      padding-bottom: 24px;
    }
  }

  @media (max-width: 860px) {
    .glyph {
      display: none;
    }
  }
</style>
