const assert = require('node:assert/strict');
const { test } = require('node:test');
const { fetchWithTimeout } = require('../out/logic/testExports');

const url = 'http://localhost/messages';

function rejectOnAbort(signal) {
    return new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    });
}

test('fetchWithTimeout returns the response when fetch completes in time', async () => {
    const response = new Response('[]');
    assert.equal(await fetchWithTimeout(url, undefined, 1000, 'messages', async () => response), response);
});

test('fetchWithTimeout reports a timeout when fetch is aborted by the timer', async () => {
    await assert.rejects(
        fetchWithTimeout(url, undefined, 1000, 'messages', async (_url, init) => rejectOnAbort(init.signal)),
        { message: 'Timed out after 1s fetching messages' },
    );
});

test('fetchWithTimeout propagates other fetch errors unchanged', async () => {
    const error = new Error('Connection failed');
    await assert.rejects(
        fetchWithTimeout(url, undefined, 1000, 'messages', async () => { throw error; }),
        caught => caught === error,
    );
});

test('fetchWithTimeout passes through the caller request options', async () => {
    const init = { method: 'POST', body: '{}' };
    await fetchWithTimeout(url, init, 1000, 'messages', async (requestUrl, requestInit) => {
        assert.equal(requestUrl, url);
        assert.equal(requestInit.method, init.method);
        assert.equal(requestInit.body, init.body);
        assert.ok(requestInit.signal instanceof AbortSignal);
        return new Response();
    });
});

test('fetchWithTimeout keeps the timeout active while consuming the response', async () => {
    const fetchImpl = async (_url, init) => {
        const response = new Response();
        response.json = () => rejectOnAbort(init.signal);
        return response;
    };
    await assert.rejects(
        fetchWithTimeout(url, undefined, 25, 'messages', fetchImpl, response => response.json()),
        { message: 'Timed out after 0s fetching messages' },
    );
});
