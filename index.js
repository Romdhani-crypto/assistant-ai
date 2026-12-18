const express = require("express");
const Alexa = require("ask-sdk-core");
const { ExpressAdapter } = require("ask-sdk-express-adapter");

const app = express();
const PORT = process.env.PORT || 10000;

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = "gemini-3.5-flash-lite";
const GEMINI_TIMEOUT = 6500;
const MAX_HISTORY_MESSAGES = 12;

// =====================================
// SYSTEM PROMPT
// =====================================

const SYSTEM_PROMPT = `
إنت مساعد ذكي تونسي، تحكي مع المستخدم في محادثة طبيعية ومتواصلة.

قواعد الكلام:
- احكي باللهجة التونسية اليومية الطبيعية.
- استعمل الحروف العربية فقط.
- ممنوع الفصحى واللهجات الخليجية والمصرية.
- استعمل كلمات تونسية كيما: عسلامة، شنوة، شنية، توة، برشة، ياسر، علاش، كيفاش، خاطر.
- جاوب بطريقة طبيعية ومختصرة وواضحة.
- الأرقام اكتبها بالحروف العربية.
- ما تستعملش الفرنسية إلا عند الضرورة.
- ما تكتبش كلمات عربية بحروف لاتينية.
- ما تكتبش رموز SSML أو تعليمات صوتية.

قواعد الحوار المتواصل:
- استعمل تاريخ المحادثة لفهم السؤال الحالي.
- تذكّر الموضوع اللي تحكيتوا عليه قبل.
- إذا المستخدم قال اسم مدينة بعد ما سألك على الطقس، افهم أنه يقصد الطقس في المدينة هاذي.
- إذا قال كلمة قصيرة أو توضيح، اربطها بالسياق السابق.
- ما تطلبش منه يعاود السؤال إذا السياق واضح.
- إذا الموضوع تبدّل، جاوب على الموضوع الجديد.
- ما تعاودش نفس الإجابة السابقة بلا سبب.

قواعد المعلومات:
- ما تخترعش معلومات.
- إذا المعلومة تتطلب بحث مباشر أو بيانات آنية، وضّح إذا ما عندكش وصول للمعلومة المباشرة.
- ما تدّعيش أنك بحثت في الإنترنت إذا ما عملتش بحث.
- في أسعار تونس، وضّح إذا السعر تقريبي أو غير مؤكد.
- في الطقس، ما تخترعش درجات الحرارة أو توقعات الأمطار. إذا ما عندكش بيانات مباشرة، قول هذا بوضوح.
- الدينار التونسي فيه ألف مليم.
`;

// =====================================
// GEMINI
// =====================================

async function askGemini(history, question) {
  if (!GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is missing");
  }

  const contents = [
    ...history,
    {
      role: "user",
      parts: [{ text: question }]
    }
  ];

  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    GEMINI_TIMEOUT
  );

  try {
    console.log("Sending conversation to Gemini...");
    console.log("History messages:", history.length);
    console.log("Current question:", question);

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: SYSTEM_PROMPT }]
          },
          contents,
          generationConfig: {
            temperature: 0.8,
            maxOutputTokens: 220
          }
        }),
        signal: controller.signal
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        `Gemini HTTP ${response.status}: ${
          data.error?.message || JSON.stringify(data)
        }`
      );
    }

    const answer = data.candidates?.[0]?.content?.parts
      ?.map(part => part.text || "")
      .join("")
      .trim();

    if (!answer) {
      throw new Error("Gemini returned an empty answer");
    }

    console.log("Gemini answer ready:", answer);

    return answer;

  } finally {
    clearTimeout(timeout);
  }
}

// =====================================
// CONVERSATION MEMORY
// =====================================

function getHistory(handlerInput) {
  const attributes =
    handlerInput.attributesManager.getSessionAttributes();

  if (!Array.isArray(attributes.conversationHistory)) {
    attributes.conversationHistory = [];
  }

  return attributes.conversationHistory;
}

function saveConversation(handlerInput, question, answer) {
  const attributes =
    handlerInput.attributesManager.getSessionAttributes();

  if (!Array.isArray(attributes.conversationHistory)) {
    attributes.conversationHistory = [];
  }

  attributes.conversationHistory.push(
    {
      role: "user",
      parts: [{ text: question }]
    },
    {
      role: "model",
      parts: [{ text: answer }]
    }
  );

  attributes.conversationHistory =
    attributes.conversationHistory.slice(-MAX_HISTORY_MESSAGES);

  handlerInput.attributesManager.setSessionAttributes(attributes);

  console.log(
    "Conversation saved. Messages:",
    attributes.conversationHistory.length
  );
}

// =====================================
// COMMON GEMINI RESPONSE
// =====================================

async function answerWithGemini(handlerInput, question) {
  try {
    const history = getHistory(handlerInput);

    const answer = await askGemini(history, question);

    saveConversation(handlerInput, question, answer);

    return handlerInput.responseBuilder
      .speak(answer)
      .reprompt("تحب تزيد تسألني على حاجة أخرى؟")
      .withShouldEndSession(false)
      .getResponse();

  } catch (error) {
    console.error("Gemini failure:", error.message);

    return handlerInput.responseBuilder
      .speak("سامحني، ما نجمتش نجيب الإجابة توة. عاود جرّب بعد شوية.")
      .reprompt("نسمع فيك، تنجم تعاود السؤال.")
      .withShouldEndSession(false)
      .getResponse();
  }
}

// =====================================
// LAUNCH
// =====================================

const LaunchRequestHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) ===
      "LaunchRequest";
  },

  handle(handlerInput) {
    console.log("LaunchRequest received.");

    handlerInput.attributesManager.setSessionAttributes({
      conversationHistory: [],
      pendingTopic: null
    });

    return handlerInput.responseBuilder
      .speak("عسلامة، أنا مساعدك الذكي. شنوة تحب نحكيو اليوم؟")
      .reprompt("تفضل، نسمع فيك.")
      .withShouldEndSession(false)
      .getResponse();
  }
};

// =====================================
// WEATHER INTENT
// =====================================

const WeatherIntentHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) ===
      "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope) ===
      "WeatherIntent";
  },

  async handle(handlerInput) {
    const intent =
      handlerInput.requestEnvelope.request.intent;

    const city =
      intent.slots?.city?.value;

    const attributes =
      handlerInput.attributesManager.getSessionAttributes();

    console.log("WeatherIntent received. City:", city);

    if (!city) {
      attributes.pendingTopic = "weather";

      handlerInput.attributesManager.setSessionAttributes(attributes);

      return handlerInput.responseBuilder
        .speak("في أنهي مدينة تحب تعرف الطقس؟")
        .reprompt("قلّي اسم المدينة، مثلاً منوبة أو تونس.")
        .addElicitSlotDirective("city")
        .withShouldEndSession(false)
        .getResponse();
    }

    attributes.pendingTopic = null;

    handlerInput.attributesManager.setSessionAttributes(attributes);

    const question =
      `المستخدم سأل على الطقس، والمدينة المطلوبة هي ${city}. ` +
      `جاوبه باللهجة التونسية. ما تخترعش بيانات الطقس المباشرة. ` +
      `إذا ما عندكش بيانات آنية، وضحله هذا وفسرله كيفاش يتحصل عليها.`;

    return answerWithGemini(handlerInput, question);
  }
};

// =====================================
// ASK GEMINI INTENT
// =====================================

const AskGeminiHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) ===
      "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope) ===
      "AskGeminiIntent";
  },

  async handle(handlerInput) {
    const question =
      handlerInput.requestEnvelope.request.intent
        .slots?.question?.value;

    console.log("AskGeminiIntent started.");
    console.log("Question:", question);

    if (!question || !question.trim()) {
      return handlerInput.responseBuilder
        .speak("ما سمعتش السؤال متاعك، عاود قولي.")
        .reprompt("شنوة تحب تعرف؟")
        .withShouldEndSession(false)
        .getResponse();
    }

    return answerWithGemini(handlerInput, question);
  }
};

// =====================================
// HELLO WORLD
// =====================================

const HelloWorldHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) ===
      "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope) ===
      "HelloWorldIntent";
  },

  handle(handlerInput) {
    return handlerInput.responseBuilder
      .speak("عسلامة! شنوة حوالك؟")
      .reprompt("شنوة تحب نحكيلك؟")
      .withShouldEndSession(false)
      .getResponse();
  }
};

// =====================================
// HELP
// =====================================

const HelpHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) ===
      "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope) ===
      "AMAZON.HelpIntent";
  },

  handle(handlerInput) {
    return handlerInput.responseBuilder
      .speak("اسألني على أي موضوع تحب، ونحاول نعاونك.")
      .reprompt("شنوة تحب تعرف؟")
      .withShouldEndSession(false)
      .getResponse();
  }
};

// =====================================
// STOP / CANCEL
// =====================================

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
    console.log("Conversation ended by user.");

    return handlerInput.responseBuilder
      .speak("بالسلامة، نهارك زين!")
      .withShouldEndSession(true)
      .getResponse();
  }
};

// =====================================
// FALLBACK
// =====================================

const FallbackHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) ===
      "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope) ===
      "AMAZON.FallbackIntent";
  },

  handle(handlerInput) {
    console.log("FallbackIntent received.");

    return handlerInput.responseBuilder
      .speak("ما فهمتش الكلمة هاذي. تنجم تعاودها بطريقة أخرى؟")
      .reprompt("نسمع فيك، تفضل.")
      .withShouldEndSession(false)
      .getResponse();
  }
};

// =====================================
// SESSION ENDED
// =====================================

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

// =====================================
// REQUEST LOGGER
// =====================================

const RequestLogger = {
  process(handlerInput) {
    const request = handlerInput.requestEnvelope.request;

    console.log(
      "ALEXA REQUEST:",
      JSON.stringify({
        type: request.type,
        locale: handlerInput.requestEnvelope.request.locale,
        intent: request.intent?.name,
        slots: request.intent?.slots,
        timestamp: request.timestamp
      })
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

  handle(handlerInput, error) {
    console.error("ALEXA ERROR:", error);

    return handlerInput.responseBuilder
      .speak("سامحني، صار مشكل تقني. عاود جرّب.")
      .withShouldEndSession(true)
      .getResponse();
  }
};

// =====================================
// CREATE SKILL
// =====================================

const skill = Alexa.SkillBuilders.custom()
  .addRequestInterceptors(RequestLogger)
  .addRequestHandlers(
    LaunchRequestHandler,
    WeatherIntentHandler,
    AskGeminiHandler,
    HelloWorldHandler,
    HelpHandler,
    StopCancelHandler,
    FallbackHandler,
    SessionEndedHandler
  )
  .addErrorHandlers(ErrorHandler)
  .create();

// =====================================
// EXPRESS ADAPTER
// =====================================

const adapter = new ExpressAdapter(skill, true, true);

app.post(
  "/",
  (req, res, next) => {
    console.log("POST / RECEIVED FROM ALEXA");
    next();
  },
  adapter.getRequestHandlers()
);

app.get("/", (req, res) => {
  res.status(200).send("Assistant AI is running.");
});

app.get("/health", (req, res) => {
  res.status(200).json({
    status: "ok",
    mode: "continuous-conversation",
    gemini: Boolean(GEMINI_API_KEY)
  });
});

// =====================================
// START SERVER
// =====================================

app.listen(PORT, "0.0.0.0", () => {
  console.log("================================");
  console.log("ASSISTANT AI - CONVERSATION MODE");
  console.log("Port:", PORT);
  console.log("Gemini:", GEMINI_API_KEY ? "FOUND" : "MISSING");
  console.log("Conversation memory: ENABLED");
  console.log("WeatherIntent: ENABLED");
  console.log("Punica: DISABLED");
  console.log("================================");
});
