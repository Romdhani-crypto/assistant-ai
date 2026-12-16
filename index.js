const express = require("express");
const Alexa = require("ask-sdk-core");
const { ExpressAdapter } = require("ask-sdk-express-adapter");

const app = express();
const PORT = process.env.PORT || 10000;

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

const GEMINI_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash"
];

const GEMINI_TIMEOUT = 7000;

// =====================================
// GEMINI SYSTEM PROMPT
// =====================================

const SYSTEM_PROMPT = `
إنت مساعد ذكي تونسي.

احكي ديما باللهجة التونسية اليومية الطبيعية.
استعمل الحروف العربية فقط.
ممنوع تحكي بالفصحى أو باللهجات الخليجية أو المصرية.
استعمل كلمات تونسية كيما:
عسلامة، شنوة، شنية، توة، برشة، ياسر، علاش، كيفاش، خاطر، إي، لا.

جاوب بطريقة طبيعية كيما إنسان تونسي يحكي.
ما تستعملش مقدمات طويلة.
خلي الإجابات واضحة ومختصرة.
في الحكايات والنكت، احكي بطريقة ممتعة وطبيعية.
ما تستعملش الفرنسية إلا عند الضرورة.
اكتب الأرقام بالحروف العربية وما تكتبهاش بالأرقام.
ما تكتبش كلمات عربية بحروف لاتينية.
ما تكتبش تعليمات صوتية أو رموز SSML.
`;


// =====================================
// GEMINI FUNCTION
// =====================================

async function askGemini(question) {
  if (!GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is missing");
  }

  let lastError;

  for (const model of GEMINI_MODELS) {
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      GEMINI_TIMEOUT
    );

    try {
      console.log("Trying Gemini model:", model);

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_API_KEY}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: SYSTEM_PROMPT }]
            },
            contents: [
              {
                role: "user",
                parts: [{ text: question }]
              }
            ],
            generationConfig: {
              temperature: 0.8,
              maxOutputTokens: 180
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

    } catch (error) {
      lastError = error;

      if (error.name === "AbortError") {
        console.error("Gemini timeout:", model);
      } else {
        console.error("Gemini error:", error.message);
      }

    } finally {
      clearTimeout(timeout);
    }
  }

  throw lastError || new Error("All Gemini models failed");
}


// =====================================
// LAUNCH REQUEST
// =====================================

const LaunchRequestHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) ===
      "LaunchRequest";
  },

  handle(handlerInput) {
    console.log("LaunchRequest received.");

    return handlerInput.responseBuilder
      .speak("عسلامة، أنا مساعدك الذكي. شنوة تحب تسألني؟")
      .reprompt("تفضل، نسمع فيك.")
      .withShouldEndSession(false)
      .getResponse();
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
      handlerInput.requestEnvelope.request.intent.slots?.question?.value;

    console.log("AskGeminiIntent started.");
    console.log("Question received:", question);

    if (!question || !question.trim()) {
      return handlerInput.responseBuilder
        .speak("ما سمعتش السؤال متاعك، عاود قولي.")
        .reprompt("شنوة تحب تعرف؟")
        .withShouldEndSession(false)
        .getResponse();
    }

    try {
      const answer = await askGemini(question);

      return handlerInput.responseBuilder
        .speak(answer)
        .reprompt("تحب تسأل على حاجة أخرى؟")
        .withShouldEndSession(false)
        .getResponse();

    } catch (error) {
      console.error("Final Gemini failure:", error.message);

      return handlerInput.responseBuilder
        .speak("سامحني، صار مشكل صغير وما نجمتش نجاوبك توة. عاود جرّب بعد شوية.")
        .reprompt("تنجم تعاود تسألني.")
        .withShouldEndSession(false)
        .getResponse();
    }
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
      .speak("اسألني على أي موضوع تحب، ونعطيك الإجابة.")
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
    return handlerInput.responseBuilder
      .speak("ما فهمتش شنوة تقصد، عاود قولي بطريقة أخرى.")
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

app.post("/", (req, res, next) => {
  console.log("POST / RECEIVED FROM ALEXA");
  next();
}, adapter.getRequestHandlers());

app.get("/", (req, res) => {
  res.status(200).send("Assistant AI is running.");
});

app.get("/health", (req, res) => {
  res.status(200).json({
    status: "ok",
    mode: "gemini-test",
    gemini: Boolean(GEMINI_API_KEY)
  });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log("================================");
  console.log("ASSISTANT AI - GEMINI TEST");
  console.log("Port:", PORT);
  console.log("Gemini API key:", GEMINI_API_KEY ? "FOUND" : "MISSING");
  console.log("Punica: DISABLED");
  console.log("================================");
});
