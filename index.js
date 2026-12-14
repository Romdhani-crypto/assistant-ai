
const Alexa = require("ask-sdk-core");
const express = require("express");
const { ExpressAdapter } = require("ask-sdk-express-adapter");

const app = express();

// Tunisian dialect - French Alexa pronunciation friendly
const SYSTEM_PROMPT = `
أنت مساعد تونسي ذكي تحكي باللهجة التونسية اليومية فقط.

قواعد صارمة:
- احكي بالتونسي الطبيعي، موش بالفصحى.
- استعمل تعابير تونسية حقيقية.
- اكتب الإجابات بالحروف اللاتينية فقط.
- ممنوع استعمال الأرقام نهائيا.
- ممنوع كتابة 3 أو 7 أو 9 لتعويض الحروف.
- ممنوع استعمال الحروف العربية.
- استعمل كتابة سهلة على النطق الفرنسي.
- اكتب عسلامة هكذا: asslema
- اكتب شنوة هكذا: chnoua
- اكتب توة هكذا: taw
- اكتب علاش هكذا: alech
- اكتب برشة هكذا: barcha
- اكتب باهي هكذا: behi
- اكتب إي هكذا: ey
- اكتب صحيح هكذا: s7i7 ممنوع، استعمل sahih.
- استعمل جملا قصيرة وطبيعية.
- لا تستعمل الفرنسية إلا عند الضرورة.
- جاوب مباشرة وبطريقة ودودة.
- لا تشرح أنك تتحدث بالتونسي.
`;

async function askGemini(question) {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    console.error("GEMINI_API_KEY is missing");
    return "Meftah Gemini mouch mawjoud. Thabet fel i3dedet.";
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
            parts: [{ text: SYSTEM_PROMPT }]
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
        console.log("Answer length:", answer.length);

        return answer;
      }

      console.error("Gemini returned empty response:", model);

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

  return "Samahni, sar ta5ir. Aawed eselni.";
}

// Clean response for Alexa
function cleanForAlexa(text) {
  return String(text)
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[*_#`~]/g, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&/g, " w ")
    .replace(/[0-9٠-٩]/g, "")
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
      .speak("Asslema! Ena mousa3dek edhki. Chnoua t7eb teselni?")
      .reprompt("Chnoua t7eb teselni?")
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
    const slots =
      handlerInput.requestEnvelope.request.intent?.slots || {};

    const question =
      slots.question?.value ||
      slots.query?.value ||
      slots.searchQuery?.value ||
      "";

    console.log("Alexa question received:", question);

    if (!question.trim()) {
      return handlerInput.responseBuilder
        .speak("Chnoua t7eb teselni?")
        .reprompt("Es elni souel.")
        .getResponse();
    }

    const answer = await askGemini(question);
    const safeAnswer = cleanForAlexa(answer);

    console.log("Sending answer to Alexa.");

    return handlerInput.responseBuilder
      .speak(safeAnswer || "Samahni, ma andich ijeba.")
      .reprompt("Andek souel e5er?")
      .getResponse();
  }
};

// HelloWorld
const HelloWorldHandler = {
  canHandle(handlerInput) {
    const request = handlerInput.requestEnvelope.request;

    return request.type === "IntentRequest" &&
      request.intent?.name === "HelloWorldIntent";
  },

  handle(handlerInput) {
    return handlerInput.responseBuilder
      .speak("Asslema! Ena mousa3dek edhki. Chnoua t7eb teselni?")
      .reprompt("Chnoua t7eb teselni?")
      .getResponse();
  }
};

// Help
const HelpHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope)
      === "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope)
      === "AMAZON.HelpIntent";
  },

  handle(handlerInput) {
    return handlerInput.responseBuilder
      .speak("Es elni ay souel w njawebek.")
      .reprompt("Chnoua t7eb taaref?")
      .getResponse();
  }
};

// Stop and Cancel
const StopHandler = {
  canHandle(handlerInput) {
    const request = handlerInput.requestEnvelope.request;

    return request.type === "IntentRequest" &&
      [
        "AMAZON.StopIntent",
        "AMAZON.CancelIntent"
      ].includes(request.intent?.name);
  },

  handle(handlerInput) {
    return handlerInput.responseBuilder
      .speak("Besslema! Nharik zin.")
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
      .speak("Ma fhemtch. Aawed kolli b tari9a o5ra.")
      .reprompt("Chnoua t7eb teselni?")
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
      .speak("Sar mochkel technique. Aawed jarreb.")
      .getResponse();
  }
};

// Environment variables
const skillId = process.env.ALEXA_SKILL_ID;

if (!skillId) {
  throw new Error("ALEXA_SKILL_ID is missing");
}

// Create Alexa skill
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
