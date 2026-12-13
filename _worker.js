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

    const jsonResponse = (data, status = 200) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });

    const readJson = async () => {
      try {
        return await request.json();
      } catch {
        return null;
      }
    };

    if (request.method !== 'POST') {
      return jsonResponse({ success: false, error: 'Method not allowed' }, 405);
    }

    try {
      if (url.pathname === '/api/verify-download') {
        const body = await readJson();
        if (!body || typeof body.password !== 'string') {
          return jsonResponse({ success: false, error: 'Password required' }, 400);
        }
        if (body.password === env.DOWNLOAD_PASSWORD) {
          const apkLink = [
            'https:/',
            'github.com',
            'haleemanoorcollection-glitch',
            'its-aura-app',
            'releases',
            'download',
            'v1.0.0',
            'its-aura.apk'
          ].join('/');
          return jsonResponse({
            success: true,
            downloadUrl: apkLink,
          });
        }
        return jsonResponse({ success: false, error: 'Invalid access code' }, 401);
      }

      if (url.pathname === '/api/chat') {
        const body = await readJson();
        if (!body || !Array.isArray(body.messages)) {
          return jsonResponse({ success: false, error: 'messages array required' }, 400);
        }
        const model = body.model || 'gemini-2.5-flash';
        const contents = body.messages.map((m) => ({
          role: m.role === 'assistant' || m.role === 'model' ? 'model' : 'user',
          parts: Array.isArray(m.parts)
            ? m.parts
            : [{ text: typeof m.content === 'string' ? m.content : JSON.stringify(m.content) }],
        }));
        const geminiRes = await fetch(
          `https://googleapis.com{encodeURIComponent(
            model
          )}:generateContent?key=${encodeURIComponent(env.GEMINI_CHAT_CALL_KEY)}`,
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
        const reply =
          data?.candidates?.[0]?.content?.parts?.map((p) => p.text).filter(Boolean).join('') ||
          '';
        return jsonResponse({ reply });
      }

      if (url.pathname === '/api/live-token') {
        const model = 'gemini-2.5-flash-native-audio-preview-09-2025';
        const tokenRes = await fetch(
          `https://googleapis.com{encodeURIComponent(
            env.GEMINI_CHAT_CALL_KEY
          )}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ config: { uses: 1 } }),
          }
        );
        if (tokenRes.ok) {
          const tokenData = await tokenRes.json();
          return jsonResponse({
            token: tokenData.name || tokenData.token || null,
            key: env.GEMINI_CHAT_CALL_KEY,
            model,
          });
        }
        return jsonResponse({ token: null, key: env.GEMINI_CHAT_CALL_KEY, model });
      }

      if (url.pathname === '/api/screen-guide') {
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

        const systemInstruction = `You are 'It's Aura', an ultra-fast mobile co-pilot speaking in natural Pakistani Urdu (written in Urdu or clean Roman Urdu for TTS). Analyze the user's audio and current mobile screenshot. Ignore background video/game audio; focus only on the human voice.
- If the user says 'Open notepad', respond ONLY with JSON: {"action":"NOTEPAD_START","speech":"Ji aap bolein, main note kar rahi hoon."}.
- If isNotepadActive is true and the user says 'Close notepad', respond ONLY with JSON: {"action":"NOTEPAD_STOP","speech":"Note save ho gaya hai."}.
- If isNotepadActive is true otherwise, transcribe what the user said cleanly and respond ONLY with JSON: {"action":"NOTEPAD_APPEND","noteText":"<transcribed text>","speech":""}.
- Otherwise, determine the user's goal (using audio or previousGoal) and look at the screenshot to give ONLY ONE short, actionable next step in natural Pakistani Urdu (max 12 words). Respond ONLY with JSON: {"action":"GUIDE","goal":"<updated goal>","speech":"<Pakistani Urdu instruction>"}.`;

        const parts = [];
        if (audioBase64 && audioMimeType) {
          parts.push({ inlineData: { mimeType: audioMimeType, data: audioBase64 } });
        } else if (audioBase64) {
          parts.push({ inlineData: { mimeType: 'audio/webm', data: audioBase64 } });
        }
        if (previousGoal) {
          parts.push({ text: `Previous goal: ${previousGoal}` });
        }
        parts.push({ text: `isNotepadActive: ${isNotepadActive === true ? 'true' : 'false'}` });
        parts.push({ text: 'Analyze the screenshot and audio, then respond with JSON only.' });
        parts.push({
          inlineData: {
            mimeType: 'image/jpeg',
            data: imageBase64.replace(/^data:image\/[a-z]+;base64,/, ''),
          },
        });

        const geminiRes = await fetch(
          `https://googleapis.com{encodeURIComponent(
            env.GEMINI_SCREEN_GUIDE_KEY
          )}`,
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
        const rawText =
          data?.candidates?.[0]?.content?.parts?.map((p) => p.text).filter(Boolean).join('') ||
          '{}';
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
        { success: false, error: 'Internal error', details: String(err?.message || err) },
        500
      );
    }
  },
};
