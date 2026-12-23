(async () => {
  const { Events } = await import('/wails/runtime.js');
  const get = selector => document.querySelector(selector);
  async function waitFor(selector, text = '') {
    for (let attempt = 0; attempt < 160; attempt++) {
      const element = [...document.querySelectorAll(selector)].find(el =>
        (el instanceof HTMLTextAreaElement ? el.value : el.textContent).includes(text));
      if (element) return element;
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    throw new Error('Missing ' + selector + ' ' + text + ' in ' + document.body.innerText.slice(0, 600));
  }
  async function click(selector, text) {
    (await waitFor(selector, text)).click();
  }
  async function input(selector, text) {
    const field = await waitFor(selector);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }
  async function checkNarrow() {
    await waitFor('[aria-label="Unsubscribe from /nexus/+"]');
    await waitFor('[aria-label="Unsubscribe from other/#"]');
    if (get('[aria-label="Unsubscribe from /#"], [aria-label="Unsubscribe from #"]')) {
      throw new Error('Unexpected wildcard subscription after applying the template');
    }
  }
  async function checkSubscriptionPanel() {
    const panel = await waitFor('[aria-label="Subscriptions"]');
    const divider = await waitFor('[role="separator"][aria-label="Resize subscriptions"]');
    const height = () => panel.getBoundingClientRect().height;
    const resize = async key => {
      divider.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      await new Promise(requestAnimationFrame);
    };
    await resize('End');
    const max = height();
    if (max > innerHeight / 2 || max < get('#brokers').clientHeight / 2 - 1) {
      throw new Error('Invalid subscriptions height limit ' + max);
    }
    await resize('ArrowDown');
    const adjusted = height();
    if (adjusted >= max) throw new Error('Subscriptions did not shrink');
    await input('[aria-label="Topic filter"]', '/draft/+');
    await click('[aria-label="Collapse subscriptions"]');
    await waitFor('[aria-label="Expand subscriptions"]');
    if (height() >= adjusted || get('#subscription-controls').clientHeight) throw new Error('Panel did not collapse');
    await click('[aria-label="Expand subscriptions"]');
    await waitFor('[aria-label="Collapse subscriptions"]');
    if (height() !== adjusted || get('[aria-label="Topic filter"]').value !== '/draft/+') {
      throw new Error('Panel lost its height or draft');
    }
  }
  try {
    await click('[aria-label="Check for updates"]');
    await waitFor('dialog', 'Updates unavailable');
    await click('dialog [aria-label="Close"]');
    const dark = getComputedStyle(document.body).backgroundColor;
    await click('[aria-label="Switch to light mode"]');
    await waitFor('[aria-label="Switch to dark mode"]');
    await click('[aria-label="Message storage"]');
    await waitFor('dialog', 'messages');
    await waitFor('dialog [name="minMessages"]');
    if (dark === getComputedStyle(document.body).backgroundColor) throw new Error('Theme did not change');
    await click('dialog [aria-label="Close"]');
    await click('[aria-label="Connect to Loopback"]');
    await waitFor('[aria-label="Unsubscribe from /nexus/initial"]');
    await checkSubscriptionPanel();
    await waitFor('[aria-label="Subscribe to #"][aria-pressed="false"]:enabled');
    await waitFor('[aria-label="Subscribe to /#"][aria-pressed="false"]:enabled');
    await click('[aria-label="Add to favorites /#"]');
    await waitFor('[aria-label="Remove from favorites /#"]');
    // Keep the broker's pre-click assertion independent of WebView timing.
    const ready = new Promise(resolve => Events.Once('smoke:ready', resolve));
    await Events.Emit('smoke:manual');
    await ready;
    await click('[aria-label="Subscribe to /#"]');
    await waitFor('[aria-label="Unsubscribe from /#"]');
    await waitFor('main article', 'probe /outside');

    await Events.Emit('smoke:drop');
    await waitFor('main article', 'probe /nexus/initial');
    await waitFor('[aria-label="Subscribe to /#"][aria-pressed="false"]:enabled');
    await waitFor('[aria-label="Subscribe to #"][aria-pressed="false"]:enabled');

    await click('#brokers button', 'Templates');
    await click('[aria-label="Use Narrow"]');
    const topics = await waitFor('#broker-topics', '/nexus/+');
    if (topics.value !== '/nexus/+\nother/#') throw new Error('Unexpected template filters ' + topics.value);
    await click('dialog footer button', 'Save Changes');
    await checkNarrow();
    // Wait for a new read before asserting that the old rows are gone.
    await waitFor('main article', 'probe other/check');
    if (get('main').textContent.includes('probe /outside') || get('[aria-label="View /outside"]')) {
      throw new Error('The live view still contains /outside after applying the template');
    }

    await click('[aria-label="Disconnect Loopback"]');
    await click('[aria-label="Connect to Loopback"]');
    await checkNarrow();
    await click('nav [title="Publish"]');
    await input('input#publish-topic', '/nexus/smoke');
    await input('#publish-message', '烟雾测试');
    await click('form:has(#publish-topic) button[type="submit"]:enabled');
    await waitFor('form:has(#publish-topic) [role="status"]', 'Sent to /nexus/smoke');
    await click('nav [title="Messages"]');
    await waitFor('main article', '烟雾测试');
    await click('[aria-label="Disconnect Loopback"]');
    await click('nav [title="History"]');
    await input('#history-topic', '/nexus/smoke');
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
    await click('dialog footer button', 'Replace');
    await waitFor('body', 'Configuration imported.');
    await Events.Emit('smoke:result', 'ok');
  } catch (error) {
    await Events.Emit('smoke:result', String(error));
  }
})();
