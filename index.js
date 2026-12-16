
const Alexa = require("ask-sdk-core");
const express = require("express");
const crypto = require("crypto");
const { ExpressAdapter } = require("ask-sdk-express-adapter");

const app = express();
const audioFiles = new Map();

// =====================================
// TUNISIAN ARABIC MODE
// =====================================

// Force Tunisian Arabic for ALL Alexa locales.
// Dido will be attempted for every response.
function isArabic(handlerInput) {
  return true;
}

// =====================================
// GEMINI PROMPT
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
- افهم الأسئلة والطلبات اليومية، والنكت والقصص والألغاز.
- إذا طلب المستخدم نكتة، احكيله نكتة تونسية.
- إذا طلب قصة، احكيله قصة قصيرة وممتعة.
- إذا طلب منك قول كلمة أو جملة، قلها مباشرة.
- لا ترفض الطلبات العادية لمجرد أنها قصيرة.
- تأكد من صحة المعلومات قبل الإجابة.
- الدينار التونسي يساوي ألف مليم.
`;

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

async function askGemini(question) {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is missing");
  }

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
            parts: [{ text: SYSTEM_PROMPT_AR }]
          },
          contents: [{
            role: "user",
            parts: [{ text: question }]
          }],
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 300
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

  return "سامحني، صار تأخير. عاود اسألني.";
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
// SERVE GENERATED MP3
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
// BUILD SPEECH
// =====================================

async function buildSpeech(
  handlerInput,
  text,
  endSession = false
) {
  let speech;

  try {
    console.log("Preparing Dido speech...");

    const audioUrl = await createDidoAudio(cleanText(text));

    speech = `<speak><audio src="${audioUrl}"/></speak>`;

    console.log("Dido speech ready.");

  } catch (error) {
    console.error("Dido generation failed:", error);

    console.log("Using Alexa voice as fallback.");

    speech = cleanFrench(text);
  }

  const builder = handlerInput.responseBuilder.speak(
    speech || "Samahni."
  );

  if (endSession) {
    builder.withShouldEndSession(true);
  } else {
    builder
      .reprompt("تفضل، شنوة تحب تسألني؟")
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

    const greeting =
      "عسلامة! أنا مساعدك الذكي. شنوة تحب تسألني؟";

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
      return buildSpeech(
        handlerInput,
        "شنوة تحب تسألني؟"
      );
    }

    console.log("Sending question to Gemini...");

    const answer = await askGemini(question);

    console.log("Gemini answer ready.");
    console.log("Sending answer to Dido.");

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

    const message =
      "عسلامة! أنا مساعدك الذكي. شنوة تحب تسألني؟";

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

    return buildSpeech(
      handlerInput,
      "اسألني على أي موضوع، ونجاوبك بالتونسي."
    );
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

    return buildSpeech(
      handlerInput,
      "بالسلامة! نهارك زين.",
      true
    );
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

    return buildSpeech(
      handlerInput,
      "ما فهمتكش. عاود قلّي بطريقة أخرى."
    );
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

    return buildSpeech(
      handlerInput,
      "سامحني، صار مشكل تقني. عاود جرّب."
    );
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
// CREATE SKILL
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
