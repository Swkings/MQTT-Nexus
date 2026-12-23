(async () => {
  const { Events, Window } = await import('/wails/runtime.js');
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
  async function checkWindowHeader() {
    const bar = await waitFor('.nx-titlebar');
    const drag = element => getComputedStyle(element).getPropertyValue('--wails-draggable').trim();
    if (bar.textContent.includes('MQTT Nexus') || drag(bar) !== 'drag' || drag(bar.querySelector('button')) !== 'no-drag') {
      throw new Error('Invalid window header or drag regions');
    }
    if (navigator.platform.startsWith('Mac')) return;
    await waitFor('[aria-label="Minimise window"]');
    await waitFor('[aria-label="Close window"]');
    await click('[aria-label="Maximise window"]');
    await waitFor('[aria-label="Restore window"]');
    if (!await Window.IsMaximised()) throw new Error('Window did not maximise');
    bar.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await waitFor('[aria-label="Maximise window"]');
    if (await Window.IsMaximised()) throw new Error('Window did not restore');
  }
  async function checkNarrow() {
    await waitFor('[aria-label="Unsubscribe from /nexus/+"]');
    await waitFor('[aria-label="Unsubscribe from other/#"]');
    if (get('[aria-label="Unsubscribe from /#"], [aria-label="Unsubscribe from #"]')) {
      throw new Error('Unexpected wildcard subscription after applying the template');
    }
  }
  async function checkNewTemplate() {
    await click('#brokers [aria-label="Add broker"]');
    await click('[aria-label="Topic templates"]');
    const topics = '/nexus/initial\nquick/+\n/#';
    await input('#library-alias', 'Quick');
    await input('#template-topics', topics);
    await click('dialog:has(#template-topics) button[type="submit"]:enabled');
    await waitFor('dialog:has(#template-topics) [role="status"]', 'Quick');
    await click('dialog footer button:enabled', 'Use in draft');
    await waitFor('#broker-topics', topics);
    await chooseTemplate('Twin', '#broker-topics', '/nexus/+\nother/#');
    await chooseTemplate('Narrow', '#broker-topics', '/nexus/+\nother/#');
    await click('dialog:has(#broker-topics) [aria-label="Close"]');
    await click('#brokers [aria-label="Edit Loopback"]');
    await chooseTemplate('Quick', '#broker-topics', topics);
    await click('dialog:has(#broker-topics) [aria-label="Close"]');
  }
  async function chooseTemplate(name, field, expected) {
    const option = await waitFor('select[aria-label="Choose topic template"] option', name);
    option.parentElement.value = option.value;
    option.parentElement.dispatchEvent(new Event('change', { bubbles: true }));
    const topics = await waitFor(field, expected);
    if (topics.value !== expected) throw new Error('Incorrect filters from ' + name);
    if (!option.selected) throw new Error('Template selection changed from ' + name);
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
  async function checkBrokerManager() {
    const search = '#broker-manager input[type="search"]';
    const toggle = 'input[type="checkbox"][aria-label="Show Loopback in sidebar"]';
    const disconnect = '[aria-label="Disconnect Loopback"]';
    await waitFor('#brokers ' + disconnect);
    for (const [query, show] of [['127.0.0.1', false], ['Loopback', true]]) {
      await click('#brokers [aria-label="Manage brokers"]');
      await waitFor('#broker-manager ' + toggle);
      await input(search, 'no-such-broker');
      await waitFor(`#broker-manager:not(:has(${toggle}))`);
      await input(search, query);
      await click('#broker-manager ' + toggle + (show ? ':not(:checked)' : ':checked'));
      await waitFor(show ? '#brokers ' + disconnect : `#brokers:not(:has(${disconnect}))`);
      await waitFor('header [aria-label="Disconnect"]:enabled');
      if (show) {
        await click('#broker-manager [aria-label="Broker configuration"]');
        const editor = '#broker-configuration textarea[aria-label="Brokers JSON"]';
        const save = '#broker-configuration [aria-label="Save changes"]';
        const brokers = JSON.parse((await waitFor(editor, 'Loopback')).value);
        await input(editor, '[');
        await waitFor('#broker-configuration [role="alert"]');
        await waitFor(save + ':disabled');
        brokers.push({
          ...brokers[0], id: 'loop-copy', name: 'Loopback copy', clientId: 'desktop-copy', showInSidebar: false,
        });
        await input(editor, JSON.stringify(brokers));
        await click(save + ':enabled');
        const copy = 'input[type="checkbox"][aria-label="Show Loopback copy in sidebar"]:not(:checked)';
        await waitFor('body:not(:has(#broker-configuration)) #broker-manager ' + copy);
        if (get('#brokers [aria-label="Connect to Loopback copy"]')) {
          throw new Error('Hidden copy appeared in sidebar');
        }
      }
      await click('#broker-manager [aria-label="Done"]');
      await new Promise(requestAnimationFrame);
      const message = await waitFor('#publish-message');
      if (get('#broker-manager')?.getClientRects().length || !message.getClientRects().length ||
          message.value !== '烟雾测试' || get('#publish-topic')?.value !== '/nexus/smoke') {
        throw new Error('Broker manager did not return to the publish draft');
      }
      if (Boolean(get('#brokers ' + disconnect)) !== show) throw new Error('Sidebar visibility reverted after Done');
    }
  }
  try {
    await checkNewTemplate();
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
    await click('#brokers button', 'Templates');
    await chooseTemplate('Root', '#template-topics', '/#');
    await waitFor('dialog footer button:disabled', 'Add subscriptions');
    await click('dialog input[type="checkbox"]:not(:checked)');
    // Keep the broker's pre-click assertion independent of WebView timing.
    const ready = new Promise(resolve => Events.Once('smoke:ready', resolve));
    await Events.Emit('smoke:manual');
    await ready;
    await click('dialog footer button:enabled', 'Add subscriptions');
    await waitFor('[aria-label="Unsubscribe from /#"]');
    await waitFor('main article', 'probe /outside');

    await Events.Emit('smoke:drop');
    await waitFor('main article', 'probe /nexus/initial');
    await waitFor('[aria-label="Subscribe to /#"][aria-pressed="false"]:enabled');
    await waitFor('[aria-label="Subscribe to #"][aria-pressed="false"]:enabled');

    await click('#brokers button', 'Templates');
    await chooseTemplate('Quick', '#template-topics', '/nexus/initial\nquick/+\n/#');
    await click('dialog footer button:enabled', 'Add subscriptions');
    await waitFor('[aria-label="Unsubscribe from quick/+"]');
    await waitFor('main article', 'probe quick/sample');
    await waitFor('[aria-label="Unsubscribe from /nexus/initial"]');
    await waitFor('[aria-label="Subscribe to /#"]');

    await click('#brokers button', 'Templates');
    await chooseTemplate('Narrow', '#template-topics', '/nexus/+\nother/#');
    await click('dialog button[aria-pressed]', 'Replace');
    await click('dialog footer button:enabled', 'Replace subscriptions');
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
    await checkBrokerManager();
    await click('form:has(#publish-topic) button[type="submit"]:enabled');
    await waitFor('form:has(#publish-topic) [role="status"]', 'Sent to /nexus/smoke');
    await click('nav [title="Messages"]');
    await waitFor('main article', '烟雾测试');
    await click('[aria-label="Disconnect Loopback"]');
    await click('nav [title="History"]');
    await input('#history-topic', '/nexus/smoke');
    await click('form:has(#history-topic) button[type="submit"]:enabled');
    await waitFor('[aria-label="Message history"]', '烟雾测试');
    // Exercise native window controls after the desktop has finished mapping the WebView.
    await checkWindowHeader();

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
