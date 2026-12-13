
const Alexa = require("ask-sdk-core");
const express = require("express");
const { ExpressAdapter } = require("ask-sdk-express-adapter");

const app = express();

const SYSTEM_PROMPT = `
أنت مساعد ذكاء اصطناعي شخصي.
تحدث دائما باللهجة التونسية اليومية.
جاوب بطريقة طبيعية ومباشرة ومختصرة.
استعمل الفرنسية أو الإنجليزية فقط عند الضرورة.
تجنب Markdown والرموز الغريبة.
`;

async function askGemini(question) {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    console.error("GEMINI_API_KEY is missing");
    return "مفتاح Gemini موش موجود. تثبت من الإعدادات.";
  }

  const models = [
    "gemini-3.8-flash",
    "gemini-3.5-flash"
  ];

  for (const model of models) {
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
            parts: [{ text: SYSTEM_PROMPT }]
          },
          contents: [{
            role: "user",
            parts: [{ text: question }]
          }],
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 400
          }
        }),
        signal: AbortSignal.timeout(18000)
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
        console.log("Answer length:", answer.length);
        return answer;
      }

      console.error("Gemini returned no text:", responseText);

    } catch (error) {
      console.error(`Gemini ${model} error:`, error.message);
    }
  }

  return "سامحني، Gemini ما جاوبنيش توا. عاود جرّب بعد شوية.";
}

function cleanForAlexa(text) {
  return String(text)
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[*_#`~]/g, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&/g, " و ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 5000);
}

// Launch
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

// Gemini questions
const AskGeminiHandler = {
  canHandle(handlerInput) {
    const request = handlerInput.requestEnvelope.request;

    return request.type === "IntentRequest" &&
      request.intent?.name === "AskGeminiIntent";
  },

  async handle(handlerInput) {
    const request = handlerInput.requestEnvelope.request;
    const slots = request.intent?.slots || {};

    const question =
      slots.question?.value ||
      slots.query?.value ||
      slots.searchQuery?.value ||
      "";

    if (!question.trim()) {
      return handlerInput.responseBuilder
        .speak("شنوة تحب تسألني؟")
        .reprompt("اسألني سؤال.")
        .getResponse();
    }

    console.log("Alexa question received:", question);

    const answer = await askGemini(question);
    const safeAnswer = cleanForAlexa(answer);

    console.log("Sending answer to Alexa.");

    return handlerInput.responseBuilder
      .speak(safeAnswer || "سامحني ما عنديش إجابة.")
      .reprompt("عندك سؤال آخر؟")
      .getResponse();
  }
};

// HelloWorldIntent
const HelloWorldHandler = {
  canHandle(handlerInput) {
    const request = handlerInput.requestEnvelope.request;

    return request.type === "IntentRequest" &&
      request.intent?.name === "HelloWorldIntent";
  },

  handle(handlerInput) {
    return handlerInput.responseBuilder
      .speak("عسلامة! أنا مساعدك الذكي. شنوة تحب تسألني؟")
      .reprompt("شنوة تحب تسألني؟")
      .getResponse();
  }
};

// Help
const HelpHandler = {
  canHandle(handlerInput) {
    const request = handlerInput.requestEnvelope.request;

    return request.type === "IntentRequest" &&
      request.intent?.name === "AMAZON.HelpIntent";
  },

  handle(handlerInput) {
    return handlerInput.responseBuilder
      .speak("اسألني أي سؤال ونجاوبك بالتونسي.")
      .reprompt("شنوة تحب تعرف؟")
      .getResponse();
  }
};

// Stop and Cancel
const StopHandler = {
  canHandle(handlerInput) {
    const request = handlerInput.requestEnvelope.request;

    return request.type === "IntentRequest" &&
      ["AMAZON.StopIntent", "AMAZON.CancelIntent"]
        .includes(request.intent?.name);
  },

  handle(handlerInput) {
    return handlerInput.responseBuilder
      .speak("بالسلامة! نهارك زين.")
      .withShouldEndSession(true)
      .getResponse();
  }
};

// Session ended
const SessionEndedHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope)
      === "SessionEndedRequest";
  },

  handle(handlerInput) {
    console.log("Alexa session ended.");
    return handlerInput.responseBuilder.getResponse();
  }
};

// Fallback
const FallbackRequestHandler = {
  canHandle() {
    return true;
  },

  handle(handlerInput) {
    const request = handlerInput.requestEnvelope.request;

    console.log("UNHANDLED REQUEST:", JSON.stringify({
      type: request.type,
      intent: request.intent?.name,
      slots: request.intent?.slots
    }));

    return handlerInput.responseBuilder
      .speak("ما فهمتش الطلب. عاود قولي بطريقة أخرى.")
      .reprompt("شنوة تحب تسألني؟")
      .getResponse();
  }
};

// Errors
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

// Environment variables
const skillId = process.env.ALEXA_SKILL_ID;

if (!skillId) {
  throw new Error("ALEXA_SKILL_ID is missing");
}

// Build skill
const skill = Alexa.SkillBuilders.custom()
  .withSkillId(skillId)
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

// Alexa adapter
const adapter = new ExpressAdapter(skill, true, true);

// Health check
app.get("/", (req, res) => {
  res.status(200).send("Assistant AI is running");
});

// Alexa endpoint
app.post("/", adapter.getRequestHandlers());

// Start server
const PORT = process.env.PORT || 10000;

app.listen(PORT, "0.0.0.0", () => {
  console.log("Assistant AI server started on port " + PORT);
});
