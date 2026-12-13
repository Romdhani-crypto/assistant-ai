
const Alexa = require("ask-sdk-core");
const express = require("express");
const { ExpressAdapter } = require("ask-sdk-express-adapter");

const app = express();

const SYSTEM_PROMPT = `
أنت مساعد ذكاء اصطناعي شخصي.
تحدث دائما باللهجة التونسية اليومية.
جاوب بطريقة طبيعية ومباشرة ومختصرة.
استعمل الفرنسية أو الإنجليزية فقط عند الضرورة.
`;

async function askGemini(question) {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    return "مفتاح Gemini موش موجود.";
  }

  const models = [
    "gemini-3.8-flash",
    "gemini-3.5-flash"
  ];

  for (const model of models) {
    try {
      const url =
        "https://generativelanguage.googleapis.com/v1beta/models/" +
        model +
        ":generateContent";

      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: SYSTEM_PROMPT }]
          },
          contents: [{
            role: "user",
            parts: [{ text: question }]
          }]
        })
      });

      if (!response.ok) {
        continue;
      }

      const data = await response.json();

      const answer = data.candidates?.[0]?.content?.parts
        ?.map(part => part.text || "")
        .join("");

      if (answer && answer.trim()) {
        return answer.trim();
      }
    } catch (error) {
      console.error("Gemini error:", error.message);
    }
  }

  return "سامحني، ما نجمتش نجاوبك توا. عاود جرّب بعد شوية.";
}

const LaunchHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope)
      === "LaunchRequest";
  },

  handle(handlerInput) {
    return handlerInput.responseBuilder
      .speak("عسلامة! أنا مساعدك الذكي. شنوة تحب تسألني؟")
      .reprompt("شنوة تحب تسألني؟")
      .getResponse();
  }
};

const AskGeminiHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope)
      === "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope)
      === "AskGeminiIntent";
  },

  async handle(handlerInput) {
    const question =
      handlerInput.requestEnvelope.request.intent
        .slots?.question?.value || "";

    if (!question.trim()) {
      return handlerInput.responseBuilder
        .speak("شنوة تحب تسألني؟")
        .reprompt("اسألني سؤال.")
        .getResponse();
    }

    const answer = await askGemini(question);

    return handlerInput.responseBuilder
      .speak(answer)
      .reprompt("عندك سؤال آخر؟")
      .getResponse();
  }
};

const HelpHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope)
      === "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope)
      === "AMAZON.HelpIntent";
  },

  handle(handlerInput) {
    return handlerInput.responseBuilder
      .speak("اسألني أي سؤال ونجاوبك بالتونسي.")
      .reprompt("شنوة تحب تعرف؟")
      .getResponse();
  }
};

const StopHandler = {
  canHandle(handlerInput) {
    const type = Alexa.getRequestType(handlerInput.requestEnvelope);
    const name = Alexa.getIntentName(handlerInput.requestEnvelope);

    return type === "IntentRequest" &&
      (name === "AMAZON.StopIntent" ||
       name === "AMAZON.CancelIntent");
  },

  handle(handlerInput) {
    return handlerInput.responseBuilder
      .speak("بالسلامة! نهارك زين.")
      .withShouldEndSession(true)
      .getResponse();
  }
};

const SessionEndedHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope)
      === "SessionEndedRequest";
  },

  handle(handlerInput) {
    return handlerInput.responseBuilder.getResponse();
  }
};

const ErrorHandler = {
  canHandle() {
    return true;
  },

  handle(handlerInput, error) {
    console.error("Alexa error:", error);

    return handlerInput.responseBuilder
      .speak("صار مشكل تقني. عاود جرّب.")
      .getResponse();
  }
};

const skillId = process.env.ALEXA_SKILL_ID;

if (!skillId) {
  throw new Error("ALEXA_SKILL_ID is missing");
}

const skill = Alexa.SkillBuilders.custom()
  .withSkillId(skillId)
  .addRequestHandlers(
    LaunchHandler,
    AskGeminiHandler,
    HelpHandler,
    StopHandler,
    SessionEndedHandler
  )
  .addErrorHandlers(ErrorHandler)
  .create();

const adapter = new ExpressAdapter(skill, true, true);

app.get("/", (req, res) => {
  res.status(200).send("Assistant AI is running");
});

app.post("/", adapter.getRequestHandlers());

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log("Assistant AI server started on port " + PORT);
});
    
