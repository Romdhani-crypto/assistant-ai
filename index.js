
const express = require("express");
const Alexa = require("ask-sdk-core");
const { ExpressAdapter } = require("ask-sdk-express-adapter");

const app = express();
const PORT = process.env.PORT || 10000;

// =====================================
// TEST MODE - WITHOUT GEMINI OR PUNICA
// =====================================

const LaunchRequestHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) ===
      "LaunchRequest";
  },

  handle(handlerInput) {
    console.log("TEST: LaunchRequest received.");

    return handlerInput.responseBuilder
      .speak("عسلامة، الاختبار يخدم بنجاح. أنا مساعدك الذكي.")
      .reprompt("تفضل، شنوة تحب تسألني؟")
      .withShouldEndSession(false)
      .getResponse();
  }
};

// استقبال الأسئلة
const AskGeminiHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) ===
      "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope) ===
      "AskGeminiIntent";
  },

  handle(handlerInput) {
    const question =
      handlerInput.requestEnvelope.request.intent.slots?.question?.value;

    console.log("TEST: Question received:", question);

    return handlerInput.responseBuilder
      .speak("وصلني سؤالك بنجاح. الاختبار يخدم.")
      .reprompt("تفضل، اسألني سؤال آخر.")
      .withShouldEndSession(false)
      .getResponse();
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

  handle(handlerInput) {
    console.log("TEST: HelloWorldIntent received.");

    return handlerInput.responseBuilder
      .speak("عسلامة! أنا مساعدك الذكي.")
      .reprompt("شنوة تحب تسألني؟")
      .withShouldEndSession(false)
      .getResponse();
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

  handle(handlerInput) {
    return handlerInput.responseBuilder
      .speak("تنجم تسألني على أي موضوع تحب.")
      .reprompt("شنوة تحب تعرف؟")
      .withShouldEndSession(false)
      .getResponse();
  }
};

// إيقاف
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
    console.log("TEST: Stop received.");

    return handlerInput.responseBuilder
      .speak("بالسلامة، نهارك زين!")
      .withShouldEndSession(true)
      .getResponse();
  }
};

// Fallback
const FallbackHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) ===
      "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope) ===
      "AMAZON.FallbackIntent";
  },

  handle(handlerInput) {
    return handlerInput.responseBuilder
      .speak("ما فهمتش، عاود قولي.")
      .reprompt("شنوة تحب تسألني؟")
      .withShouldEndSession(false)
      .getResponse();
  }
};

// نهاية الجلسة
const SessionEndedHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) ===
      "SessionEndedRequest";
  },

  handle(handlerInput) {
    console.log("TEST: Session ended.");
    return handlerInput.responseBuilder.getResponse();
  }
};

// تسجيل كل الطلبات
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

// معالجة الأخطاء
const ErrorHandler = {
  canHandle() {
    return true;
  },

  handle(handlerInput, error) {
    console.error("TEST ALEXA ERROR:", error);

    return handlerInput.responseBuilder
      .speak("صار مشكل في الاختبار.")
      .withShouldEndSession(true)
      .getResponse();
  }
};

// إنشاء Skill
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

// Express Adapter
const adapter = new ExpressAdapter(skill, true, true);

// استقبال Alexa
app.post("/", (req, res, next) => {
  console.log("POST / RECEIVED FROM ALEXA");
  next();
}, adapter.getRequestHandlers());

// اختبار السيرفر
app.get("/", (req, res) => {
  res.status(200).send("Assistant AI is running.");
});

// اختبار POST
app.get("/health", (req, res) => {
  res.status(200).json({
    status: "ok",
    mode: "test",
    alexa: "ready"
  });
});

// تشغيل السيرفر
app.listen(PORT, "0.0.0.0", () => {
  console.log("================================");
  console.log("Assistant AI TEST MODE");
  console.log("Port:", PORT);
  console.log("Gemini: DISABLED");
  console.log("Punica: DISABLED");
  console.log("Alexa: READY");
  console.log("================================");
});
