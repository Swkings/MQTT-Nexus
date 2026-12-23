(async () => {
  const { Events } = await import('/wails/runtime.js');
  const get = selector => document.querySelector(selector);
  async function waitFor(selector, text = '') {
    for (let attempt = 0; attempt < 160; attempt++) {
      const element = get(selector);
      if (element && element.textContent.includes(text)) return element;
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    throw new Error('Missing ' + selector + ' ' + text + ' in ' + document.body.innerText.slice(0, 600));
  }
  async function click(selector) {
    (await waitFor(selector)).click();
  }
  async function input(selector, text) {
    const field = await waitFor(selector);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }
  try {
    await waitFor('[aria-label="Check for updates"]');
    const dark = getComputedStyle(document.body).backgroundColor;
    await click('[aria-label="Switch to light mode"]');
    await waitFor('html.theme-light');
    await click('[aria-label="Message storage"]');
    await waitFor('dialog', 'messages');
    await waitFor('dialog [name="minMessages"]');
    if (dark === getComputedStyle(document.body).backgroundColor) throw new Error('Theme did not change');
    await click('dialog [aria-label="Close"]');
    await click('[aria-label="Connect to Loopback"]');
    await waitFor('[aria-label="Unsubscribe from nexus/smoke"]');
    await click('nav [title="Publish"]');
    await input('input#publish-topic', 'nexus/smoke');
    await input('#publish-message', '烟雾测试');
    await click('form:has(#publish-topic) button[type="submit"]:enabled');
    await waitFor('form:has(#publish-topic) [role="status"]', 'Sent to nexus/smoke');
    await click('nav [title="Messages"]');
    await waitFor('main', '烟雾测试');
    await click('[aria-label="Disconnect Loopback"]');
    await click('nav [title="History"]');
    await input('#history-topic', 'nexus/smoke');
    await click('form:has(#history-topic) button[type="submit"]:enabled');
    await waitFor('[aria-label="Message history"]', '烟雾测试');

    // Import a backup into the temporary profile and exit as soon as React reports success.
    const file = await waitFor('#brokers input[type="file"]');
    const backup = {
      format: 'mqtt-nexus-config', version: 1,
      data: {
        brokers: [], savedCredentials: [], savedTopicTemplates: [],
        savedHosts: [{ id: 'test', alias: '本机', host: 'localhost' }],
        theme: { mode: 'light', overlay: 'transparent' },
      },
    };
    const files = new DataTransfer();
    files.items.add(new File([JSON.stringify(backup)], 'smoke.json', { type: 'application/json' }));
    file.files = files.files;
    file.dispatchEvent(new Event('change', { bubbles: true }));
    await waitFor('dialog', 'Replace all settings');
    await click('dialog footer button.nx-primary');
    await waitFor('body', 'Configuration imported.');
    await Events.Emit('smoke:result', 'ok');
  } catch (error) {
    await Events.Emit('smoke:result', String(error));
  }
})();
