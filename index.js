
const Alexa = require("ask-sdk-core");
const express = require("express");
const crypto = require("crypto");
const { ExpressAdapter } = require("ask-sdk-express-adapter");

const app = express();
const audioFiles = new Map();

// =====================================
// TUNISIAN ARABIC PROMPTS
// =====================================

const SYSTEM_PROMPT_AR = `
أنت مساعد تونسي ذكي تحكي باللهجة التونسية اليومية فقط.

القواعد:
- احكي بالتونسي الطبيعي المستعمل في تونس.
- استعمل الحروف العربية فقط.
- ممنوع الفصحى والأسلوب الرسمي.
- استعمل تعابير تونسية حقيقية وطبيعية.
- اكتب الأعداد بالحروف العربية وليس بالأرقام.
- استعمل جملا قصيرة وسهلة للنطق.
- لا تستعمل الفرنسية إلا عند الضرورة.
- جاوب مباشرة وبطريقة ودودة.
- لا تشرح أنك تتحدث بالتونسي.
`;

const SYSTEM_PROMPT_FR = `
أنت مساعد تونسي ذكي تحكي باللهجة التونسية اليومية.

القواعد:
- اكتب بالحروف اللاتينية فقط.
- ممنوع الحروف العربية.
- ممنوع الأرقام.
- استعمل كتابة سهلة على النطق الفرنسي.
- اكتب عسلامة: asslema
- اكتب شنوة: chnoua
- اكتب توة: taw
- اكتب علاش: alech
- اكتب برشة: barcha
- اكتب باهي: behi
- اكتب إي: ey
- اكتب صحيح: sahih
- استعمل جملا قصيرة وطبيعية.
- لا تستعمل الفرنسية إلا عند الضرورة.
- جاوب مباشرة وبطريقة ودودة.
`;

// =====================================
// LANGUAGE DETECTION
// =====================================

function isArabic(handlerInput) {
  const locale =
    handlerInput.requestEnvelope.request.locale || "";

  return locale.toLowerCase().startsWith("ar");
}

// =====================================
// TEXT CLEANING
// =====================================

function cleanText(text) {
  return String(text)
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[*_#\`~]/g, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 4500);
}

function cleanFrench(text) {
  return cleanText(text)
    .replace(/[0-9٠-٩]/g, "")
    .replace(/&/g, " w ")
    .slice(0, 5000);
}

// =====================================
// GEMINI
// =====================================

async function askGemini(question, arabic) {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is missing");
  }

  const systemPrompt = arabic
    ? SYSTEM_PROMPT_AR
    : SYSTEM_PROMPT_FR;

  const models = [
    "gemini-3.5-flash-lite",
    "gemini-3.5-flash"
  ];

  for (const model of models) {
    const controller = new AbortController();

    const timeout = setTimeout(() => {
      controller.abort();
    }, 2800);

    try {
      console.log("Trying Gemini model:", model);

      const url =
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: systemPrompt }]
          },
          contents: [{
            role: "user",
            parts: [{ text: question }]
          }],
          generationConfig: {
            temperature: 0.5,
            maxOutputTokens: 250
          }
        }),
        signal: controller.signal
      });

      const responseText = await response.text();

      if (!response.ok) {
        console.error(
          `Gemini ${model} HTTP ${response.status}:`,
          responseText
        );
        continue;
      }

      const data = JSON.parse(responseText);

      const answer = data.candidates?.[0]?.content?.parts
        ?.map(part => part.text || "")
        .join("")
        .trim();

      if (answer) {
        console.log("Gemini response received:", model);
        console.log("Answer:", answer);

        return answer;
      }

      console.error("Gemini returned an empty answer:", model);

    } catch (error) {
      console.error(
        `Gemini ${model} error:`,
        error.name,
        error.message
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  return arabic
    ? "سامحني، صار تأخير. عاود اسألني."
    : "Samahni, sar ta5ir. Aawed eselni.";
}

// =====================================
// PUNICA DIDO AUDIO
// =====================================

async function createDidoAudio(text) {
  const apiKey = process.env.PUNICA_API_KEY;

  if (!apiKey) {
    throw new Error("PUNICA_API_KEY is missing");
  }

  console.log("Sending text to Punica Dido...");

  const response = await fetch(
    "https://punica.tn/api/v1/audio/speech",
    {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: "dido",
        input: text.slice(0, 4500),
        voice: "dido",
        language: "aeb",
        response_format: "mp3"
      })
    }
  );

  if (!response.ok) {
    const errorText = await response.text();

    console.error(
      "Punica error:",
      response.status,
      errorText
    );

    throw new Error(`Punica HTTP ${response.status}`);
  }

  const audioBuffer = Buffer.from(
    await response.arrayBuffer()
  );

  if (!audioBuffer.length) {
    throw new Error("Punica returned empty audio");
  }

  const id = crypto.randomUUID();

  audioFiles.set(id, {
    buffer: audioBuffer,
    expiresAt: Date.now() + 5 * 60 * 1000
  });

  const baseUrl =
    process.env.PUBLIC_BASE_URL ||
    process.env.RENDER_EXTERNAL_URL ||
    "https://assistant-ai-3mng.onrender.com";

  const audioUrl = `${baseUrl}/audio/${id}.mp3`;

  console.log("Dido audio URL:", audioUrl);
  console.log("Dido audio generated:", audioBuffer.length, "bytes");

  return audioUrl;
}

// =====================================
// SERVE MP3 FILES
// =====================================

app.get("/audio/:id.mp3", (req, res) => {
  const id = req.params.id;
  const audio = audioFiles.get(id);

  if (!audio || Date.now() > audio.expiresAt) {
    audioFiles.delete(id);
    return res.status(404).send("Audio expired");
  }

  res.set({
    "Content-Type": "audio/mpeg",
    "Content-Length": audio.buffer.length,
    "Cache-Control": "public, max-age=300"
  });

  return res.send(audio.buffer);
});

// =====================================
// BUILD SPEECH AND KEEP SESSION OPEN
// =====================================

async function buildSpeech(
  handlerInput,
  text,
  endSession = false
) {
  const arabic = isArabic(handlerInput);
  let speech;

  if (arabic) {
    try {
      const audioUrl = await createDidoAudio(cleanText(text));

      speech = `<speak><audio src="${audioUrl}"/></speak>`;

    } catch (error) {
      console.error("Dido generation failed:", error);

      console.log("Using Alexa voice as fallback.");

      speech = cleanFrench(text);
    }

  } else {
    speech = cleanFrench(text);
  }

  const builder = handlerInput.responseBuilder.speak(
    speech || "Samahni."
  );

  if (endSession) {
    builder.withShouldEndSession(true);

  } else {
    const repromptText = arabic
      ? "تفضل، شنوة تحب تسألني؟"
      : "Tafaddhel, chnoua t7eb teselni?";

    builder
      .reprompt(repromptText)
      .withShouldEndSession(false);
  }

  return builder.getResponse();
}

// =====================================
// LAUNCH
// =====================================

const LaunchHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(
      handlerInput.requestEnvelope
    ) === "LaunchRequest";
  },

  async handle(handlerInput) {
    console.log("LaunchRequest received.");

    const greeting = isArabic(handlerInput)
      ? "عسلامة! أنا مساعدك الذكي. شنوة تحب تسألني؟"
      : "Asslema! Ena mousa3dek edhki. Chnoua t7eb teselni?";

    return buildSpeech(handlerInput, greeting);
  }
};

// =====================================
// ASK GEMINI
// =====================================

const AskGeminiHandler = {
  canHandle(handlerInput) {
    const request = handlerInput.requestEnvelope.request;

    return request.type === "IntentRequest" &&
      request.intent?.name === "AskGeminiIntent";
  },

  async handle(handlerInput) {
    console.log("AskGeminiIntent handler started.");

    const slots =
      handlerInput.requestEnvelope.request.intent?.slots || {};

    const question =
      slots.question?.value ||
      slots.query?.value ||
      slots.searchQuery?.value ||
      "";

    console.log("Alexa question received:", question);

    if (!question.trim()) {
      const message = isArabic(handlerInput)
        ? "شنوة تحب تسألني؟"
        : "Chnoua t7eb teselni?";

      return buildSpeech(handlerInput, message);
    }

    const arabic = isArabic(handlerInput);

    console.log("Sending question to Gemini...");

    const answer = await askGemini(question, arabic);

    console.log("Gemini answer ready.");
    console.log("Sending answer to speech engine.");

    return buildSpeech(handlerInput, answer);
  }
};

// =====================================
// HELLO WORLD
// =====================================

const HelloWorldHandler = {
  canHandle(handlerInput) {
    const request = handlerInput.requestEnvelope.request;

    return request.type === "IntentRequest" &&
      request.intent?.name === "HelloWorldIntent";
  },

  async handle(handlerInput) {
    console.log("HelloWorldIntent received.");

    const message = isArabic(handlerInput)
      ? "عسلامة! أنا مساعدك الذكي. شنوة تحب تسألني؟"
      : "Asslema! Ena mousa3dek edhki. Chnoua t7eb teselni?";

    return buildSpeech(handlerInput, message);
  }
};

// =====================================
// HELP
// =====================================

const HelpHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(
      handlerInput.requestEnvelope
    ) === "IntentRequest" &&
      Alexa.getIntentName(
        handlerInput.requestEnvelope
      ) === "AMAZON.HelpIntent";
  },

  async handle(handlerInput) {
    console.log("HelpIntent received.");

    const message = isArabic(handlerInput)
      ? "اسألني على أي موضوع، ونجاوبك بالتونسي."
      : "Es elni ay souel w njawebek.";

    return buildSpeech(handlerInput, message);
  }
};

// =====================================
// STOP AND CANCEL
// =====================================

const StopHandler = {
  canHandle(handlerInput) {
    const request = handlerInput.requestEnvelope.request;

    return request.type === "IntentRequest" &&
      [
        "AMAZON.StopIntent",
        "AMAZON.CancelIntent"
      ].includes(request.intent?.name);
  },

  async handle(handlerInput) {
    console.log("Stop or Cancel received.");

    const message = isArabic(handlerInput)
      ? "بالسلامة! نهارك زين."
      : "Besslema! Nharik zin.";

    return buildSpeech(handlerInput, message, true);
  }
};

// =====================================
// SESSION ENDED
// =====================================

const SessionEndedHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(
      handlerInput.requestEnvelope
    ) === "SessionEndedRequest";
  },

  handle(handlerInput) {
    console.log("Alexa session ended.");

    return handlerInput.responseBuilder.getResponse();
  }
};

// =====================================
// FALLBACK
// =====================================

const FallbackRequestHandler = {
  canHandle() {
    return true;
  },

  async handle(handlerInput) {
    const request = handlerInput.requestEnvelope.request;

    console.log(
      "UNHANDLED REQUEST:",
      JSON.stringify({
        type: request.type,
        intent: request.intent?.name,
        slots: request.intent?.slots
      })
    );

    const message = isArabic(handlerInput)
      ? "ما فهمتكش. عاود قلّي بطريقة أخرى."
      : "Ma fhemtch. Aawed kolli b tari9a o5ra.";

    return buildSpeech(handlerInput, message);
  }
};

// =====================================
// ERROR HANDLER
// =====================================

const ErrorHandler = {
  canHandle() {
    return true;
  },

  async handle(handlerInput, error) {
    console.error("Alexa error:", error);

    const message = isArabic(handlerInput)
      ? "سامحني، صار مشكل تقني. عاود جرّب."
      : "Sar mochkel technique. Aawed jarreb.";

    return buildSpeech(handlerInput, message);
  }
};

// =====================================
// ENVIRONMENT VARIABLES
// =====================================

const skillId = process.env.ALEXA_SKILL_ID;

if (!skillId) {
  throw new Error("ALEXA_SKILL_ID is missing");
}

// =====================================
// CREATE ALEXA SKILL
// =====================================

const skill = Alexa.SkillBuilders.custom()

  .withSkillId(skillId)

  .addRequestInterceptors({
    process(handlerInput) {
      const request =
        handlerInput.requestEnvelope.request;

      console.log(
        "ALEXA REQUEST:",
        JSON.stringify({
          type: request.type,
          locale: request.locale,
          intent: request.intent?.name,
          slots: request.intent?.slots
        })
      );
    }
  })

  .addRequestHandlers(
    LaunchHandler,
    AskGeminiHandler,
    HelloWorldHandler,
    HelpHandler,
    StopHandler,
    SessionEndedHandler,
    FallbackRequestHandler
  )

  .addErrorHandlers(ErrorHandler)

  .create();

// =====================================
// ALEXA ADAPTER
// =====================================

const adapter = new ExpressAdapter(skill, true, true);

// =====================================
// HEALTH CHECK
// =====================================

app.get("/", (req, res) => {
  res.status(200).send("Assistant AI is running");
});

// =====================================
// ALEXA ENDPOINT
// =====================================

app.post("/", adapter.getRequestHandlers());

// =====================================
// START SERVER
// =====================================

const PORT = process.env.PORT || 10000;

app.listen(PORT, "0.0.0.0", () => {
  console.log(
    "Assistant AI server started on port " + PORT
  );
});
