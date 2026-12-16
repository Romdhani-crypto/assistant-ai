const express = require("express");
const Alexa = require("ask-sdk-core");
const { ExpressAdapter } = require("ask-sdk-express-adapter");
const crypto = require("crypto");

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 10000;

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const PUNICA_API_KEY = process.env.PUNICA_API_KEY;

const GEMINI_MODEL = "gemini-3.5-flash-lite";

const GEMINI_TIMEOUT = 3500;
const DIDO_TIMEOUT = 3500;

const BASE_URL =
  process.env.PUBLIC_BASE_URL ||
  process.env.RENDER_EXTERNAL_URL ||
  "https://assistant-ai-3mng.onrender.com";

// Cache للصوت
const audioCache = new Map();

// تنظيف النص قبل إرساله للصوت
function cleanText(text) {
  return String(text || "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/[*_#`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// حماية النص داخل SSML
function escapeSSML(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// طلب Gemini مع مهلة محدودة
async function askGemini(question) {
  if (!GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY missing");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT);

  try {
    console.log("Sending question to Gemini:", question);

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{
              text:
                "إنت مساعد تونسي ذكي. جاوب ديما باللهجة التونسية اليومية الطبيعية، موش بالفصحى وموش باللهجات الأخرى. استعمل الحروف العربية. خلي الإجابة واضحة وطبيعية ومختصرة. في القصص والنكت، احكي بطريقة ممتعة. اكتب الأرقام بالحروف العربية. ما تستعملش الفرنسية إلا عند الضرورة. معلومة مهمة: الدينار التونسي فيه ألف مليم."
            }]
          },
          contents: [{
            role: "user",
            parts: [{ text: question }]
          }],
          generationConfig: {
            temperature: 0.8,
            maxOutputTokens: 180
          }
        }),
        signal: controller.signal
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Gemini HTTP ${response.status}: ${errorText}`);
    }

    const data = await response.json();

    const answer =
      data.candidates?.[0]?.content?.parts
        ?.map(part => part.text || "")
        .join(" ")
        .trim();

    if (!answer) {
      throw new Error("Gemini returned an empty answer");
    }

    console.log("Gemini answer ready.");
    return cleanText(answer);

  } finally {
    clearTimeout(timer);
  }
}

// توليد صوت Dido
async function createDidoAudio(text) {
  if (!PUNICA_API_KEY) {
    throw new Error("PUNICA_API_KEY missing");
  }

  const cleaned = cleanText(text);

  // استعمال الصوت المحفوظ إذا موجود
  const cached = audioCache.get(cleaned);

  if (cached && cached.expires > Date.now()) {
    console.log("Using cached Dido audio.");
    return cached.url;
  }

  const controller = new AbortController();

  const timer = setTimeout(() => {
    controller.abort();
  }, DIDO_TIMEOUT);

  try {
    console.log("Sending text to Punica Dido...");

    const response = await fetch(
      "https://punica.tn/api/v1/audio/speech",
      {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${PUNICA_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: "dido",
          input: cleaned,
          voice: "dido",
          language: "aeb",
          response_format: "mp3"
        }),
        signal: controller.signal
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Punica HTTP ${response.status}: ${errorText}`);
    }

    const audioBuffer = Buffer.from(await response.arrayBuffer());

    if (!audioBuffer.length) {
      throw new Error("Punica returned empty audio");
    }

    const id = crypto.randomUUID();

    audioCache.set(cleaned, {
      id,
      buffer: audioBuffer,
      expires: Date.now() + 5 * 60 * 1000,
      url: `${BASE_URL}/audio/${id}.mp3`
    });

    console.log("Dido audio generated:", audioBuffer.length, "bytes");

    return `${BASE_URL}/audio/${id}.mp3`;

  } finally {
    clearTimeout(timer);
  }
}

// رابط الصوت الذي تستعمله Alexa
app.get("/audio/:id.mp3", (req, res) => {
  const id = req.params.id;

  for (const [text, item] of audioCache.entries()) {
    if (item.id === id && item.expires > Date.now()) {
      res.set({
        "Content-Type": "audio/mpeg",
        "Cache-Control": "public, max-age=300",
        "Accept-Ranges": "bytes"
      });

      return res.send(item.buffer);
    }
  }

  return res.status(404).send("Audio not found");
});

// حذف الأصوات القديمة
setInterval(() => {
  const now = Date.now();

  for (const [text, item] of audioCache.entries()) {
    if (item.expires < now) {
      audioCache.delete(text);
    }
  }
}, 60000);

// إنشاء الرد بصوت Dido أو صوت Alexa الاحتياطي
async function buildSpeech(handlerInput, text) {
  const cleaned = cleanText(text);

  console.log("Preparing Dido speech...");

  try {
    const audioUrl = await createDidoAudio(cleaned);

    console.log("Dido audio URL:", audioUrl);

    const ssml =
      `<speak><audio src="${audioUrl}"/></speak>`;

    return handlerInput.responseBuilder
      .speak(ssml)
      .reprompt("تفضل، شنوة تحب تسألني؟")
      .withShouldEndSession(false)
      .getResponse();

  } catch (error) {
    console.log("Dido generation failed:", error.message);
    console.log("Using Alexa voice as fallback.");

    return handlerInput.responseBuilder
      .speak(`<speak>${escapeSSML(cleaned)}</speak>`)
      .reprompt("تفضل، شنوة تحب تسألني؟")
      .withShouldEndSession(false)
      .getResponse();
  }
}

// فتح المساعد
const LaunchRequestHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) ===
      "LaunchRequest";
  },

  async handle(handlerInput) {
    console.log("LaunchRequest received.");

    return buildSpeech(
      handlerInput,
      "عسلامة! أنا مساعدك الذكي. شنوة تحب تسألني؟"
    );
  }
};

// استقبال الأسئلة وإرسالها إلى Gemini
const AskGeminiHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) ===
        "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope) ===
        "AskGeminiIntent";
  },

  async handle(handlerInput) {
    console.log("AskGeminiIntent handler started.");

    const question =
      handlerInput.requestEnvelope.request.intent.slots?.question?.value;

    console.log("Alexa question received:", question);

    if (!question || !question.trim()) {
      return buildSpeech(
        handlerInput,
        "ما فهمتش السؤال. عاود قولي شنوة تحب تعرف."
      );
    }

    try {
      const answer = await askGemini(question);

      console.log("Sending answer to Dido.");

      return buildSpeech(handlerInput, answer);

    } catch (error) {
      console.log("Gemini error:", error.message);

      return buildSpeech(
        handlerInput,
        "سامحني، ما نجمتش نجاوبك توّة. عاود جرّب بعد شوية."
      );
    }
  }
};

// التحية
const HelloWorldHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) ===
        "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope) ===
        "HelloWorldIntent";
  },

  async handle(handlerInput) {
    console.log("HelloWorldIntent received.");

    return buildSpeech(
      handlerInput,
      "عسلامة! أنا مساعدك الذكي. شنوة تحب تسألني؟"
    );
  }
};

// المساعدة
const HelpHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) ===
        "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope) ===
        "AMAZON.HelpIntent";
  },

  async handle(handlerInput) {
    return buildSpeech(
      handlerInput,
      "اسألني على أي موضوع تحب، ونحاول نعاونك."
    );
  }
};

// إيقاف المساعد
const StopCancelHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) ===
        "IntentRequest" &&
      [
        "AMAZON.StopIntent",
        "AMAZON.CancelIntent"
      ].includes(
        Alexa.getIntentName(handlerInput.requestEnvelope)
      );
  },

  handle(handlerInput) {
    console.log("Stop or Cancel received.");

    return handlerInput.responseBuilder
      .speak("بالسلامة، نهارك زين!")
      .withShouldEndSession(true)
      .getResponse();
  }
};

// عدم فهم الطلب
const FallbackHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) ===
        "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope) ===
        "AMAZON.FallbackIntent";
  },

  async handle(handlerInput) {
    return buildSpeech(
      handlerInput,
      "سامحني، ما فهمتش شنوة تقصد. عاود اسألني بطريقة أخرى."
    );
  }
};

// نهاية الجلسة
const SessionEndedHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) ===
      "SessionEndedRequest";
  },

  handle(handlerInput) {
    console.log("Alexa session ended.");
    return handlerInput.responseBuilder.getResponse();
  }
};

// معالجة الأخطاء
const ErrorHandler = {
  canHandle() {
    return true;
  },

  handle(handlerInput, error) {
    console.log("Alexa error:", error.message);

    return handlerInput.responseBuilder
      .speak("سامحني، صار مشكل. عاود جرّب.")
      .withShouldEndSession(true)
      .getResponse();
  }
};

// تسجيل الطلبات في Logs
const RequestLogger = {
  process(handlerInput) {
    const request = handlerInput.requestEnvelope.request;

    console.log(
      "ALEXA REQUEST:",
      JSON.stringify({
        type: request.type,
        locale: handlerInput.requestEnvelope.request.locale,
        intent: request.intent?.name,
        slots: request.intent?.slots
      })
    );
  }
};

// إنشاء Alexa Skill
const skill = Alexa.SkillBuilders.custom()
  .addRequestInterceptors(RequestLogger)
  .addRequestHandlers(
    LaunchRequestHandler,
    AskGeminiHandler,
    HelloWorldHandler,
    HelpHandler,
    StopCancelHandler,
    FallbackHandler,
    SessionEndedHandler
  )
  .addErrorHandlers(ErrorHandler)
  .create();

// ربط Alexa مع Express
const adapter = new ExpressAdapter(skill, true, true);

app.post("/", adapter.getRequestHandlers());

app.get("/", (req, res) => {
  res.send("Assistant AI is running.");
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Assistant AI running on port ${PORT}`);
});
