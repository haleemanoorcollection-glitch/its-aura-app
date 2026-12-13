const GOOGLE_API = ['https:/', 'generativelanguage.googleapis.com'].join('/');
const APK_URL = ['https:/', 'github.com', 'haleemanoorcollection-glitch', 'its-aura-app', 'releases', 'download', 'v1.0.0', 'its-aura.apk'].join('/');

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    const jsonResponse = (data, status) =>
      new Response(JSON.stringify(data), {
        status: status || 200,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });

    const readJson = async () => {
      try {
        return await request.json();
      } catch {
        return null;
      }
    };

    try {
      /* ---------------------------------------------------------------------
         GET /api/models
         --------------------------------------------------------------------- */
      if (url.pathname === '/api/models' && request.method === 'GET') {
        const res = await fetch(
          `${GOOGLE_API}/v1beta/models?key=${encodeURIComponent(env.GEMINI_CHAT_CALL_KEY)}`
        );
        if (!res.ok) {
          const errText = await res.text();
          return jsonResponse(
            { success: false, error: 'Failed to fetch models', details: errText },
            res.status
          );
        }
        const data = await res.json();
        const models = Array.isArray(data.models) ? data.models : [];

        const liveModels = [];
        const chatModels = [];

        for (const m of models) {
          const methods = Array.isArray(m.supportedGenerationMethods)
            ? m.supportedGenerationMethods
            : [];
          const id = typeof m.name === 'string' ? m.name.replace(/^models\//, '') : '';
          if (!id) continue;
          const label = m.displayName || id;

          if (methods.includes('bidiGenerateContent')) {
            liveModels.push({ id, label });
          }
          if (methods.includes('generateContent')) {
            chatModels.push({ id, label });
          }
        }

        return jsonResponse({
          chatModels,
          liveModels,
          chatDefault: 'gemini-3.5-flash',
          liveDefault: 'gemini-4-live',
        });
      }

      /* ---------------------------------------------------------------------
         POST /api/verify-download
         --------------------------------------------------------------------- */
      if (url.pathname === '/api/verify-download' && request.method === 'POST') {
        const body = await readJson();
        if (!body || typeof body.password !== 'string') {
          return jsonResponse({ success: false, error: 'Password required' }, 400);
        }
        if (body.password === env.DOWNLOAD_PASSWORD) {
          return jsonResponse({ success: true, downloadUrl: APK_URL });
        }
        return jsonResponse({ success: false, error: 'Invalid access code' }, 401);
      }

      /* ---------------------------------------------------------------------
         POST /api/chat
         --------------------------------------------------------------------- */
      if (url.pathname === '/api/chat' && request.method === 'POST') {
        const body = await readJson();
        if (!body || !Array.isArray(body.messages)) {
          return jsonResponse({ success: false, error: 'messages array required' }, 400);
        }
        const model = typeof body.model === 'string' && body.model ? body.model : 'gemini-3.5-flash';

        const contents = body.messages.map((m) => {
          const role = m && m.role === 'model' ? 'model' : 'user';
          let text = '';
          if (m && Array.isArray(m.parts) && m.parts.length > 0) {
            text = m.parts
              .map((p) => (p && typeof p.text === 'string' ? p.text : ''))
              .filter(Boolean)
              .join('\n');
          } else if (m && typeof m.content === 'string') {
            text = m.content;
          } else if (m && typeof m.text === 'string') {
            text = m.text;
          }
          return { role, parts: [{ text }] };
        });

        const geminiRes = await fetch(
          `${GOOGLE_API}/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(env.GEMINI_CHAT_CALL_KEY)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ contents }),
          }
        );

        if (!geminiRes.ok) {
          const errText = await geminiRes.text();
          return jsonResponse(
            { success: false, error: 'Gemini API error', details: errText },
            geminiRes.status
          );
        }

        const data = await geminiRes.json();
        const candidate = data && data.candidates && data.candidates[0];
        const parts =
          (candidate && candidate.content && candidate.content.parts) || [];
        const reply = parts
          .map((p) => (p && typeof p.text === 'string' ? p.text : ''))
          .filter(Boolean)
          .join('');

        return jsonResponse({ reply });
      }

      /* ---------------------------------------------------------------------
         POST /api/live-token
         --------------------------------------------------------------------- */
      if (url.pathname === '/api/live-token' && request.method === 'POST') {
        const body = (await readJson()) || {};
        const model =
          typeof body.model === 'string' && body.model ? body.model : 'gemini-4-live';

        return jsonResponse({
          key: env.GEMINI_CHAT_CALL_KEY,
          model,
          wsHost: 'generativelanguage.googleapis.com',
        });
      }

      /* ---------------------------------------------------------------------
         POST /api/screen-guide
         --------------------------------------------------------------------- */
      if (url.pathname === '/api/screen-guide' && request.method === 'POST') {
        const body = await readJson();
        if (!body || typeof body.imageBase64 !== 'string') {
          return jsonResponse({ success: false, error: 'imageBase64 required' }, 400);
        }

        const {
          imageBase64,
          audioBase64,
          audioMimeType,
          previousGoal,
          isNotepadActive,
        } = body;

        const systemInstruction =
          "You are 'It's Aura', an ultra-fast mobile co-pilot speaking in natural Pakistani Urdu (clean Roman Urdu or Urdu script for TTS). Analyze the user's audio and current mobile screenshot. Ignore background video/game audio; focus only on human speech. " +
          "If user says 'Open notepad', return JSON {\"action\":\"NOTEPAD_START\",\"speech\":\"Ji aap bolein, main note kar rahi hoon.\"}. " +
          "If isNotepadActive is true and user says 'Close notepad', return JSON {\"action\":\"NOTEPAD_STOP\",\"speech\":\"Note save ho gaya hai.\"}. " +
          "If isNotepadActive is true otherwise, return JSON {\"action\":\"NOTEPAD_APPEND\",\"noteText\":\"<transcribed speech>\",\"speech\":\"\"}. " +
          "Otherwise give ONLY ONE short next step in Pakistani Urdu (max 12 words) as JSON {\"action\":\"GUIDE\",\"goal\":\"<goal>\",\"speech\":\"<instruction>\"}.";

        const parts = [];

        if (typeof audioBase64 === 'string' && audioBase64.length > 0) {
          parts.push({
            inlineData: {
              mimeType: audioMimeType || 'audio/webm',
              data: audioBase64,
            },
          });
        }

        if (typeof previousGoal === 'string' && previousGoal.length > 0) {
          parts.push({ text: `Previous goal: ${previousGoal}` });
        }

        parts.push({
          text: `isNotepadActive: ${isNotepadActive === true ? 'true' : 'false'}`,
        });

        const cleanImage = imageBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
        parts.push({
          inlineData: {
            mimeType: 'image/jpeg',
            data: cleanImage,
          },
        });

        parts.push({
          text: 'Analyze the screenshot and audio, then respond with JSON only.',
        });

        const geminiRes = await fetch(
          `${GOOGLE_API}/v1beta/models/gemini-3.8-flash:generateContent?key=${encodeURIComponent(env.GEMINI_SCREEN_GUIDE_KEY)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemInstruction }] },
              contents: [{ role: 'user', parts }],
              generationConfig: { responseMimeType: 'application/json' },
            }),
          }
        );

        if (!geminiRes.ok) {
          const errText = await geminiRes.text();
          return jsonResponse(
            { success: false, error: 'Gemini API error', details: errText },
            geminiRes.status
          );
        }

        const data = await geminiRes.json();
        const candidate = data && data.candidates && data.candidates[0];
        const respParts =
          (candidate && candidate.content && candidate.content.parts) || [];
        const rawText = respParts
          .map((p) => (p && typeof p.text === 'string' ? p.text : ''))
          .filter(Boolean)
          .join('') || '{}';

        let parsed;
        try {
          parsed = JSON.parse(rawText);
        } catch {
          return jsonResponse(
            { success: false, error: 'Failed to parse model JSON', raw: rawText },
            502
          );
        }

        return jsonResponse(parsed);
      }

      return jsonResponse({ success: false, error: 'Not found' }, 404);
    } catch (err) {
      return jsonResponse(
        { success: false, error: 'Internal error', details: String((err && err.message) || err) },
        500
      );
    }
  },
};
