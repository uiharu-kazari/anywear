// Anna edition 0.2.0: the free core (no AI, no Energy) and the opt-in AI steps
// with their Energy labels. Anna's App Publishing Standards v1.0 require a
// useful free core, an Energy estimate on every paid action and a confirmation
// before heavy ones.

import { BRIEF, GARMENTS_TWO, GARMENT_ONE, expect, fixture, llmText, reject, test, type AnnaApp } from './support/harness';

async function enterStudio(anna: AnnaApp) {
  await anna.open();
  await anna.ui.getByRole('button', { name: 'Step in with the demo persona' }).click();
  await expect(anna.ui.getByText('Drop any screenshot')).toBeVisible();
}

/** Load an image as the screenshot: it opens in the free frame step. */
async function screenshot(anna: AnnaApp, file: string) {
  await anna.ui.getByLabel('Choose an image').setInputFiles(file);
  await expect(anna.ui.getByTestId('frame-canvas')).toBeVisible();
}

/** Drag a box over the frame canvas, in fractions of its size. */
async function drawBox(anna: AnnaApp, x0: number, y0: number, x1: number, y1: number) {
  const canvas = anna.ui.getByTestId('frame-canvas');
  const b = (await canvas.boundingBox())!;
  const m = anna.page.mouse;
  await m.move(b.x + b.width * x0, b.y + b.height * y0);
  await m.down();
  await m.move(b.x + b.width * ((x0 + x1) / 2), b.y + b.height * ((y0 + y1) / 2));
  await m.move(b.x + b.width * x1, b.y + b.height * y1);
  await m.up();
}

/** Use the whole screenshot as one piece, so the quick fit opens. */
async function useWhole(anna: AnnaApp, file: string, category?: string) {
  await screenshot(anna, file);
  if (category) await anna.ui.getByLabel('What is it?').selectOption({ label: category });
  await anna.ui.getByRole('button', { name: 'Use the whole image' }).click();
  await expect(anna.ui.getByTestId('fit-canvas')).toBeVisible();
}

test.describe('free core', () => {
  test('nothing free calls the AI or spends Energy', async ({ anna, host }) => {
    await enterStudio(anna);
    const ui = anna.ui;
    await expect(ui.getByText('Cut out the piece you like and lay it on your photo, free.', { exact: false })).toBeVisible();
    await expect(ui.getByText('Cut out a piece to see how its colors suit you.')).toBeVisible();

    // Frame: a tiny box can't be used, a real one can; the piece gets its name.
    await screenshot(anna, fixture('shirt-on-white.png'));
    const use = ui.getByRole('button', { name: 'Use this piece' });
    await expect(use).toBeDisabled();
    await ui.getByTestId('frame-canvas').hover(); // moving without a press draws nothing
    await expect(ui.getByTestId('frame-box')).toHaveCount(0);
    await drawBox(anna, 0.3, 0.3, 0.31, 0.6);
    await expect(ui.getByTestId('frame-box')).toBeVisible();
    await expect(use).toBeDisabled();
    await drawBox(anna, 0.9, 0.9, 0.1, 0.1); // drawn backwards, from bottom right
    await expect(use).toBeEnabled();
    await ui.getByLabel('Name (optional)').fill('Blue shirt');
    await use.click();
    await expect(ui.getByRole('img', { name: 'Blue shirt layer' })).toBeVisible();
    await expect(ui.getByRole('region', { name: 'Color match' }).getByRole('img', { name: 'Main colors of this piece' })).toBeVisible();

    // Quick fit: drag the piece, then size, rotate and fade it.
    const layer = ui.getByTestId('fit-layer-0');
    const before = (await layer.boundingBox())!;
    const canvas = ui.getByTestId('fit-canvas');
    await canvas.hover({ position: { x: 5, y: 5 } }); // a move with nothing held does nothing
    const m = anna.page.mouse;
    await m.move(before.x + before.width / 2, before.y + before.height / 2);
    await m.down();
    await m.move(before.x + before.width / 2 + 40, before.y + before.height / 2 + 20, { steps: 4 });
    await m.up();
    const after = (await layer.boundingBox())!;
    expect(after.x).toBeGreaterThan(before.x + 20);
    // Leaving the photo lets go of any piece.
    await m.move(5, 5, { steps: 3 });
    await ui.getByLabel('Size').fill('70');
    await ui.getByLabel('Rotate').fill('10');
    await ui.getByLabel('Opacity').fill('80');
    await expect(layer).toHaveCSS('opacity', '0.8');

    // Background removal, with its strength, and back off again.
    await ui.getByLabel('Remove background').check();
    await expect(ui.getByLabel('Strength')).toBeVisible();
    await expect(layer).toHaveAttribute('src', /^data:image\/png/);
    await ui.getByLabel('Strength').fill('60');
    await expect(ui.getByLabel('Remove background')).toBeEnabled();
    await ui.getByLabel('Remove background').uncheck();
    await expect(ui.getByLabel('Strength')).toHaveCount(0);
    await ui.getByLabel('Remove background').check();
    await expect(ui.getByLabel('Strength')).toBeVisible();

    // Save and download the look; keep the piece in the closet.
    await ui.getByRole('button', { name: 'Save look' }).click();
    await expect(ui.getByRole('alert')).toContainText('Saved to your lookbook.');
    const book = ui.getByRole('region', { name: 'Lookbook' });
    await expect(book.getByRole('img', { name: 'Quick fit: Blue shirt' })).toBeVisible();
    await expect(book.getByText('quick', { exact: true })).toBeVisible();
    const download = anna.page.waitForEvent('download');
    await ui.getByRole('button', { name: 'Download' }).click();
    expect((await download).suggestedFilename()).toBe('anywear-blue-shirt.jpg');
    await ui.getByRole('button', { name: 'Save piece to closet' }).click();
    await expect(ui.getByRole('button', { name: 'In your closet' })).toBeDisabled();
    const closet = ui.getByRole('region', { name: 'Closet' });
    await expect(closet.getByText('1/24 pieces', { exact: false })).toContainText('tap one to add it to this fit');

    // Back to the box, then start over.
    await ui.getByRole('button', { name: 'Redraw the box' }).click();
    await expect(ui.getByTestId('frame-canvas')).toBeVisible();
    await ui.getByRole('button', { name: 'Use the whole image' }).click();
    await ui.getByRole('button', { name: 'Start over' }).click();
    await expect(ui.getByText('Drop any screenshot')).toBeVisible();

    // A saved quick look reopens without the AI stylist.
    await book.getByRole('img', { name: 'Quick fit: Blue shirt' }).click();
    await expect(ui.getByText('quick fit', { exact: true })).toBeVisible();
    await expect(ui.getByText('stylist verdict')).toHaveCount(0);

    expect(host.count('llm.complete')).toBe(0);
    expect(host.count('image.generate')).toBe(0);
  });

  test('closet: mix up to three pieces, remove them, wear one on its own', async ({ anna, host }) => {
    await enterStudio(anna);
    const ui = anna.ui;
    const closet = ui.getByRole('region', { name: 'Closet' });
    await expect(closet).toHaveCount(0);

    for (const [file, name] of [
      ['swatch-rust.png', 'Rust top'],
      ['swatch-blue.png', 'Blue top'],
      ['swatch-gray.png', 'Gray top'],
      ['swatch-sage.png', 'Sage top'],
    ]) {
      await screenshot(anna, fixture(file));
      await ui.getByLabel('Name (optional)').fill(name);
      await ui.getByRole('button', { name: 'Use the whole image' }).click();
      await ui.getByRole('button', { name: 'Save piece to closet' }).click();
      await ui.getByRole('button', { name: 'Start over' }).click();
    }
    await expect(closet.getByText('4/24 pieces')).toBeVisible();
    await expect(closet.getByText('tap one', { exact: false })).toHaveCount(0);

    // Outside a fit, a closet piece starts a new fit on its own (no screenshot, so no redraw).
    await closet.getByTitle('Wear Rust top').click();
    await expect(ui.getByRole('img', { name: 'Rust top layer' })).toBeVisible();
    await expect(ui.getByRole('button', { name: 'Redraw the box' })).toHaveCount(0);

    // Add two more; the same piece twice and a fourth are ignored.
    await closet.getByTitle('Add Rust top').click();
    await closet.getByTitle('Add Blue top').click();
    await closet.getByTitle('Add Gray top').click();
    await expect(ui.getByText('3 pieces at most')).toBeVisible();
    await closet.getByTitle('Add Sage top').click();
    await expect(ui.getByRole('img', { name: /layer$/ })).toHaveCount(3);
    const pieces = ui.getByRole('group', { name: 'Pieces' });
    await expect(pieces.getByRole('button', { name: 'Rust top', exact: true })).toHaveAttribute('aria-pressed', 'true');

    // Pick the third piece, then remove it while it is the one being edited.
    await pieces.getByRole('button', { name: 'Gray top', exact: true }).click();
    await expect(pieces.getByRole('button', { name: 'Gray top', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await pieces.getByRole('button', { name: 'Remove Gray top' }).click();
    await expect(ui.getByRole('img', { name: /layer$/ })).toHaveCount(2);
    await pieces.getByRole('button', { name: 'Remove Blue top' }).click();
    await expect(pieces).toHaveCount(0);
    await expect(ui.getByRole('button', { name: 'In your closet' })).toBeDisabled();

    // Save a mixed look, then clear the closet.
    await closet.getByTitle('Add Sage top').click();
    await ui.getByRole('button', { name: 'Save look' }).click();
    await expect(ui.getByRole('region', { name: 'Lookbook' }).getByRole('img', { name: 'Quick fit: Rust top + Sage top' })).toBeVisible();
    for (const name of ['Rust top', 'Blue top', 'Gray top', 'Sage top']) {
      await closet.getByRole('button', { name: `Remove ${name} from closet` }).click();
    }
    await expect(closet).toHaveCount(0);
    expect(host.count('llm.complete')).toBe(0);
  });

  test('lookbook: compare two looks side by side and delete one', async ({ anna }) => {
    await enterStudio(anna);
    const ui = anna.ui;
    const book = ui.getByRole('region', { name: 'Lookbook' });

    await useWhole(anna, fixture('swatch-rust.png'));
    await ui.getByRole('button', { name: 'Save look' }).click();
    await expect(book.getByRole('img', { name: 'Quick fit: Top' })).toHaveCount(1);
    await expect(book.getByRole('button', { name: 'Compare two' })).toHaveCount(0);

    // A realistic try-on with a verdict, so one compared look has a verdict mark.
    await ui.getByRole('button', { name: 'Start over' }).click();
    await useWhole(anna, fixture('swatch-blue.png'), 'Dress or outfit');
    await ui.getByRole('button', { name: /Realistic AI try-on/ }).click();
    await ui.getByRole('button', { name: 'Make it' }).click();
    await ui.getByRole('button', { name: /Ask the stylist/ }).click();
    await expect(ui.getByText('87/100')).toBeVisible();
    await ui.getByRole('button', { name: 'Try another' }).click();
    await useWhole(anna, fixture('swatch-gray.png'));
    await ui.getByRole('button', { name: 'Save look' }).click();

    await book.getByRole('button', { name: 'Compare two' }).click();
    await expect(ui.getByText('Pick two looks to see them side by side.')).toBeVisible();
    await expect(book.getByRole('button', { name: /^Delete / })).toHaveCount(0);
    // Newest first: gray quick fit, blue try-on (with a verdict), rust quick fit.
    const tiles = book.getByRole('button', { name: /^(Quick fit|Try-on):/ });
    await expect(tiles).toHaveCount(3);
    await tiles.nth(0).click();
    await expect(tiles.nth(0)).toHaveAttribute('aria-pressed', 'true');
    await tiles.nth(0).click(); // tapped again: unpicked
    await expect(tiles.nth(0)).toHaveAttribute('aria-pressed', 'false');
    await tiles.nth(0).click();
    await tiles.nth(1).click();
    const compare = book.getByTestId('compare');
    await expect(compare.getByRole('img')).toHaveCount(2);
    await tiles.nth(2).click(); // a third pick drops the oldest
    await expect(tiles.nth(0)).toHaveAttribute('aria-pressed', 'false');
    await expect(compare.getByRole('img', { name: 'Compare: Outfit' })).toBeVisible();
    await expect(compare.getByRole('img', { name: 'Compare: Top' })).toBeVisible();
    await expect(compare.getByText('✓')).toHaveCount(1);
    await expect(ui.getByText('Pick two looks to see them side by side.')).toHaveCount(0);
    await book.getByRole('button', { name: 'Done comparing' }).click();
    await expect(compare).toHaveCount(0);

    await book.getByRole('button', { name: /^Delete .* look$/ }).first().click();
    await expect(book.getByRole('button', { name: /^Delete .* look$/ })).toHaveCount(2);
  });

  test('frame step: AI detection is opt-in and the box is always a way back', async ({ anna, host }) => {
    await enterStudio(anna);
    const ui = anna.ui;

    // Detection labelled with its Energy estimate; nothing found → draw it instead.
    host.llm.garments = () => llmText('[]');
    await screenshot(anna, fixture('shirt-on-white.png'));
    expect(host.count('llm.complete')).toBe(0);
    await ui.getByRole('button', { name: 'Find the clothes with AI · est. 3 Energy' }).click();
    await expect(ui.getByText('or draw a box around the piece yourself', { exact: false })).toBeVisible();
    await ui.getByRole('button', { name: 'Draw a box instead' }).click();
    await expect(ui.getByTestId('frame-canvas')).toBeVisible();

    // One piece found → straight to the quick fit (no try-on yet).
    host.llm.garments = () => llmText(JSON.stringify(GARMENT_ONE));
    await ui.getByRole('button', { name: /Find the clothes with AI/ }).click();
    await expect(ui.getByRole('img', { name: 'Camel blazer layer' })).toBeVisible();
    expect(host.count('image.generate')).toBe(0);

    // Several found → pick one, or draw it yourself.
    host.llm.garments = () => llmText(JSON.stringify(GARMENTS_TWO));
    await ui.getByRole('button', { name: 'Redraw the box' }).click();
    await ui.getByRole('button', { name: /Find the clothes with AI/ }).click();
    await expect(ui.getByText('Found 2 pieces')).toBeVisible();
    await ui.getByRole('button', { name: 'Draw it myself' }).click();
    await ui.getByRole('button', { name: /Find the clothes with AI/ }).click();
    await ui.getByRole('button', { name: 'Sage slip dress' }).click();
    await expect(ui.getByRole('img', { name: 'Sage slip dress layer' })).toBeVisible();
    expect(host.count('image.generate')).toBe(0);

    // Leaving the frame step for another screenshot.
    await ui.getByRole('button', { name: 'Redraw the box' }).click();
    await ui.getByRole('button', { name: 'Choose another screenshot' }).click();
    await expect(ui.getByText('Drop any screenshot')).toBeVisible();

    // A box that cannot be cut out says so.
    await screenshot(anna, fixture('shirt-on-white.png'));
    await anna.ui.locator('body').evaluate(() => {
      HTMLCanvasElement.prototype.toDataURL = () => {
        throw new Error('canvas too large');
      };
    });
    await ui.getByRole('button', { name: 'Use the whole image' }).click();
    await expect(ui.getByText('Could not cut that piece out of the screenshot')).toBeVisible();
  });
});

test.describe('AI steps show their Energy and wait for a yes', () => {
  test('the realistic try-on is confirmed in the page, once', async ({ anna, host }) => {
    await enterStudio(anna);
    const ui = anna.ui;
    await expect(ui.getByRole('button', { name: 'Read my skin · est. 4 Energy' })).toBeVisible();
    await expect(ui.getByText('ai skin read, try-on + stylist are optional', { exact: false })).toBeVisible();
    await useWhole(anna, fixture('shirt-on-white.png'));

    const tryOn = ui.getByRole('button', { name: 'Realistic AI try-on · est. 12 Energy' });
    const dialog = ui.getByRole('dialog', { name: 'Make a realistic try-on?' });

    // Not now, Escape (other keys do nothing) and a click outside all cancel.
    await tryOn.click();
    await expect(dialog).toContainText('Estimated cost: 12 Energy');
    await dialog.getByText('The quick fit above stays free.', { exact: false }).click(); // inside: stays open
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Not now' }).click();
    await expect(dialog).toHaveCount(0);
    await tryOn.click();
    await anna.page.keyboard.press('a');
    await expect(dialog).toBeVisible();
    await anna.page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await tryOn.click();
    await ui.locator('div.fixed.inset-0').filter({ has: dialog }).click({ position: { x: 5, y: 5 } });
    await expect(dialog).toHaveCount(0);
    expect(host.count('image.generate')).toBe(0);

    // A double press on "Make it" starts one paid try-on.
    await tryOn.click();
    await anna.evalApp(() => {
      const b = [...document.querySelectorAll('button')].find((x) => x.textContent === 'Make it')!;
      b.click();
      b.click();
    }, null);
    await expect(ui.getByRole('img', { name: 'You wearing Top' })).toBeVisible();
    expect(host.count('image.generate')).toBe(1);

    // The try-on is in the lookbook at once, without a verdict, and the
    // stylist waits to be asked.
    const book = ui.getByRole('region', { name: 'Lookbook' });
    await expect(book.getByRole('img', { name: 'Try-on: Top' })).toBeVisible();
    await expect(ui.getByRole('button', { name: 'Ask the stylist · est. 3 Energy' })).toBeVisible();
    expect(host.count('llm.complete')).toBe(0);
  });

  test('the stylist is asked by a button, and again for a new occasion', async ({ anna, host }) => {
    await enterStudio(anna);
    const ui = anna.ui;
    await useWhole(anna, fixture('shirt-on-white.png'));
    await ui.getByRole('button', { name: /Realistic AI try-on/ }).click();
    await ui.getByRole('button', { name: 'Make it' }).click();
    await expect(ui.getByText('Want a second opinion for', { exact: false })).toContainText('a regular day out?');

    // Changing the occasion before asking costs nothing.
    await ui.getByRole('button', { name: 'the office' }).click();
    expect(host.count('llm.complete')).toBe(0);
    await ui.getByRole('button', { name: /Ask the stylist/ }).click();
    await expect(ui.getByText('stylist verdict · the office')).toBeVisible();
    await expect(ui.getByRole('button', { name: /Ask again for/ })).toHaveCount(0);

    // A new occasion offers a new verdict, with its cost; nothing runs by itself.
    await ui.getByRole('button', { name: 'a first date' }).click();
    expect(host.count('llm.complete')).toBe(1);
    await ui.getByRole('button', { name: 'Ask again for a first date · est. 3 Energy' }).click();
    await expect(ui.getByText('stylist verdict · a first date')).toBeVisible();
    expect(host.count('llm.complete')).toBe(2);

    // A failed ask offers "Ask again" with its cost.
    host.llm.verdict = () => reject('APP_ERR_INTERNAL', 'busy');
    await ui.getByRole('button', { name: 'a night out' }).click();
    await ui.getByRole('button', { name: /Ask again for a night out/ }).click();
    await expect(ui.getByRole('button', { name: 'Ask again · est. 3 Energy' })).toBeVisible();
  });
});

test.describe('color match (free, from the pixels)', () => {
  /** Use a solid-color image as the selfie and pick the skin tone from it. */
  async function pickSkin(anna: AnnaApp, file: string) {
    const ui = anna.ui;
    await ui.locator('label', { hasText: 'New selfie' }).locator('input').setInputFiles(fixture(file));
    await expect(ui.getByRole('button', { name: /Read my skin/ })).toBeVisible();
    const panel = ui.getByRole('region', { name: 'Color match' });
    const button = panel.getByRole('button', { name: /Pick my skin tone|Pick again/ });
    await button.click();
    await panel.getByRole('img', { name: 'Tap your skin to pick its tone' }).click();
    await expect(panel.getByText(/^Your skin tone #/)).toBeVisible();
  }

  async function check(anna: AnnaApp, file: string, verdict: string, note: string | RegExp, category?: string) {
    const ui = anna.ui;
    const panel = ui.getByRole('region', { name: 'Color match' });
    await useWhole(anna, fixture(file), category);
    await expect(panel.getByText(verdict, { exact: true })).toBeVisible();
    await expect(panel.getByText(note)).toBeVisible();
    await ui.getByRole('button', { name: 'Start over' }).click();
  }

  test('skin tone against the piece, and today’s palette', async ({ anna, host }) => {
    await enterStudio(anna);
    const ui = anna.ui;
    const panel = ui.getByRole('region', { name: 'Color match' });

    // No skin tone yet.
    await check(anna, 'swatch-rust.png', 'Works', 'Pick your skin tone with the eyedropper for a personal match.');

    // Picking can be cancelled; then a warm skin tone.
    await panel.getByRole('button', { name: 'Pick my skin tone' }).click();
    await panel.getByRole('button', { name: 'Cancel' }).click();
    await pickSkin(anna, 'skin-warm.png');
    await check(anna, 'swatch-rust.png', 'Flattering', /in line with your warm undertone/);
    await check(anna, 'swatch-blue.png', 'Tricky near the face', /while your skin reads warm/);
    await check(anna, 'swatch-black.png', 'Flattering', 'It contrasts strongly with your skin, so it will stand out.');
    // Four colors at once (dark navy, near-white, yellow-green, pink-red).
    await useWhole(anna, fixture('stripes.png'));
    await expect(panel.getByText(/^(Flattering|Works|Tricky near the face)$/)).toBeVisible();
    await ui.getByRole('button', { name: 'Start over' }).click();

    await pickSkin(anna, 'skin-cool.png');
    await check(anna, 'swatch-gray.png', 'Flattering', 'Its main color is a neutral, which suits almost any skin tone.');
    await check(anna, 'swatch-rust.png', 'Tricky near the face', /while your skin reads cool/);

    await pickSkin(anna, 'skin-neutral.png');
    await check(anna, 'swatch-magenta.png', 'Flattering', /Your skin reads neutral, so cool colors/, 'Bottoms');
    await check(anna, 'swatch-tan.png', 'Flattering', /wash you out near the face/);

    // Clear the skin tone; read the skin for today's palette.
    await panel.getByRole('button', { name: 'Clear' }).click();
    await expect(panel.getByText('No skin tone yet')).toBeVisible();
    await ui.getByRole('button', { name: /Read my skin/ }).click();
    await expect(ui.getByText(`“${BRIEF.headline}”`)).toBeVisible();
    await check(anna, 'swatch-rust.png', 'Tricky near the face', 'Close to Brick red, which today’s brief says to avoid.');
    await check(anna, 'swatch-sage.png', 'Works', 'Close to Sage from today’s palette.');
    await check(anna, 'swatch-camel.png', 'Works', 'Pick your skin tone with the eyedropper for a personal match.');

    // The panel follows the realistic try-on too.
    await useWhole(anna, fixture('swatch-rust.png'));
    await ui.getByRole('button', { name: /Realistic AI try-on/ }).click();
    await ui.getByRole('button', { name: 'Make it' }).click();
    await expect(ui.getByRole('img', { name: 'You wearing Top' })).toBeVisible();
    await expect(panel.getByText('Tricky near the face', { exact: true })).toBeVisible();
    expect(host.count('image.generate')).toBe(1);
  });

  test('without a selfie the skin tone comes from the full-body photo', async ({ anna }) => {
    await anna.open();
    const ui = anna.ui;
    await ui.getByRole('button', { name: 'Use my own photos' }).click();
    await ui.getByLabel('Full-body photo · required').setInputFiles(fixture('skin-warm.png'));
    await ui.getByRole('button', { name: 'Enter the fitting room' }).click();
    const panel = ui.getByRole('region', { name: 'Color match' });
    await panel.getByRole('button', { name: 'Pick my skin tone' }).click();
    await panel.getByRole('img', { name: 'Tap your skin to pick its tone' }).click();
    await expect(panel.getByRole('button', { name: 'Pick again' })).toBeVisible();
    await check(anna, 'swatch-rust.png', 'Flattering', /in line with your warm undertone/);
  });
});
