import express from "express";
import path from "path";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

const app = express();
const PORT = 3000;

// Set up body parsers with generous limits to support image uploads
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

// Path normalization for Netlify Serverless environment
app.use((req, res, next) => {
  // Netlify redirects /api/* to /.netlify/functions/api/:splat
  // This means req.url can arrive as /.netlify/functions/api/generate or /generate
  if (req.url.startsWith("/.netlify/functions/api")) {
    req.url = req.url.replace("/.netlify/functions/api", "/api");
  } else if (!req.url.startsWith("/api") && req.url !== "/" && req.url !== "/index.html" && !req.url.startsWith("/static")) {
    const isServerless = process.env.NETLIFY === "true" || process.env.AWS_LAMBDA_FUNCTION_NAME !== undefined;
    if (isServerless) {
      req.url = "/api" + req.url;
    }
  }
  next();
});

// Whitelist of valid style URLs to protect against SSRF and proxy reference images correctly
const STYLE_WHITELIST: Record<string, string> = {
  logo: "https://stepenice.hr/wp-content/uploads/2026/04/cropped-logo1.png.webp",
  wooden: "https://stepenice.hr/wp-content/uploads/elementor/thumbs/IMG_0534-rmvotaevsg4473n8c19owrwsq3gsy2omx5pbxrzexs.jpg",
  metal: "https://stepenice.hr/wp-content/uploads/elementor/thumbs/Fazana-3-rmvvn611japb70hrktffn88irlkbfrsxq54s8hf1b4.jpeg",
  circular: "https://stepenice.hr/wp-content/uploads/elementor/thumbs/C20-Nero-Rovere-rmvuumng1dmwp7y37zc7fxhphg84qlibgw32p1qc80.jpeg",
  spiral: "https://stepenice.hr/wp-content/uploads/elementor/thumbs/Stairs-Peljesac-rmvv5dwy94d1kkbkemqhz7rm877ctw7qa4v4f1s50g.jpeg",
  floating: "https://stepenice.hr/wp-content/uploads/elementor/thumbs/Escalera-sa-staklom-Frankfurt-rmvw4oqqx4opld1m9w23mb2td57lwoctsuvl95fvc0.jpeg",
  outdoor: "https://stepenice.hr/wp-content/uploads/elementor/thumbs/F20-Rovinj-rmvveu6iz5aubelb7ptg1twh9om88bqk8x0w57rmg0.jpeg"
};

// In-memory cache for fetched style images (stores base64 string)
const styleBase64Cache: Record<string, { data: string; mimeType: string }> = {};

// Helper to fetch and convert style image to base64
async function getStyleImageBase64(styleId: string): Promise<{ data: string; mimeType: string }> {
  if (styleBase64Cache[styleId]) {
    return styleBase64Cache[styleId];
  }

  const url = STYLE_WHITELIST[styleId];
  if (!url) {
    throw new Error(`Invalid style ID: ${styleId}`);
  }

  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Referer": "https://stepenice.hr/",
        "Origin": "https://stepenice.hr"
      }
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch reference style image from ${url}. Status: ${response.status}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const base64 = buffer.toString("base64");
    
    // Determine mimeType from URL
    let mimeType = "image/jpeg";
    if (url.toLowerCase().endsWith(".png")) {
      mimeType = "image/png";
    } else if (url.toLowerCase().endsWith(".webp")) {
      mimeType = "image/webp";
    }

    const result = { data: base64, mimeType };
    styleBase64Cache[styleId] = result;
    return result;
  } catch (error) {
    console.warn(`Error fetching original URL ${url} for style ${styleId}, falling back to highly-available source...`, error);
    
    // FALLBACK URL map if stepenice.hr is down or times out
    const fallbackUrls: Record<string, string> = {
      logo: "https://stepenice.hr/wp-content/uploads/2026/04/cropped-logo1.png.webp", // Retry or fallback to same
      wooden: "https://images.unsplash.com/photo-1582268611958-ebfd161ef9cf?auto=format&fit=crop&q=80&w=1000",
      metal: "https://images.unsplash.com/photo-1505691938895-1758d7feb511?auto=format&fit=crop&q=80&w=1000",
      circular: "https://images.unsplash.com/photo-1545464693-f1798a373343?auto=format&fit=crop&q=80&w=1000",
      spiral: "https://images.unsplash.com/photo-1563298723-dcfebaa392e3?auto=format&fit=crop&q=80&w=1000",
      floating: "https://images.unsplash.com/photo-1600607687920-4e2a09cf159d?auto=format&fit=crop&q=80&w=1000",
      outdoor: "https://images.unsplash.com/photo-1507089947368-19c1da9775ae?auto=format&fit=crop&q=80&w=1000"
    };

    const fbUrl = fallbackUrls[styleId];
    try {
      const fbResponse = await fetch(fbUrl);
      if (!fbResponse.ok) {
        throw new Error(`Fallback response was not OK for ${styleId}`);
      }
      const arrayBuffer = await fbResponse.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      const base64 = buffer.toString("base64");
      
      let mimeType = "image/jpeg";
      if (fbUrl.includes(".png")) mimeType = "image/png";
      else if (fbUrl.includes(".webp")) mimeType = "image/webp";

      const result = { data: base64, mimeType };
      styleBase64Cache[styleId] = result;
      return result;
    } catch (fbError) {
      console.error(`Failed both primary and fallback for style ${styleId}`, fbError);
      throw error; // throw original error if fallback also fails
    }
  }
}

// Lazy initialization helper for Gemini SDK client
let geminiClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI {
  if (!geminiClient) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is not configured in environment variables.");
    }
    geminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        }
      }
    });
  }
  return geminiClient;
}

// 1. Health API Route
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", stylesAvailable: Object.keys(STYLE_WHITELIST) });
});

// 2. Image Proxy API Route - solves browser CORS issues when loading thumbnail previews directly in the iframe
app.get("/api/proxy-image", async (req, res) => {
  try {
    const { style } = req.query;
    if (!style || typeof style !== "string" || !STYLE_WHITELIST[style]) {
      res.status(400).json({ error: "Invalid or missing style parameter. Use wooden, metal, circular, spiral, floating, or outdoor." });
      return;
    }

    const { data, mimeType } = await getStyleImageBase64(style);
    const buffer = Buffer.from(data, "base64");
    
    res.setHeader("Content-Type", mimeType);
    res.setHeader("Cache-Control", "public, max-age=86400"); // Cache for 1 day
    res.send(buffer);
  } catch (error: any) {
    console.error("Proxy image error:", error);
    res.status(500).json({ error: error.message || "Failed to proxy reference image." });
  }
});

// 3. Generate Staircase API Route
app.post("/api/generate", async (req, res) => {
  try {
    const { userImage, styleId, aspectRatio = "4:3", customPrompt } = req.body;

    if (!userImage) {
      res.status(400).json({ error: "Korisnička fotografija prostora je obavezna." });
      return;
    }
    if (!styleId || !STYLE_WHITELIST[styleId]) {
      res.status(400).json({ error: `Nevaljao stil stepenica. Odaberite jedan od: ${Object.keys(STYLE_WHITELIST).join(", ")}` });
      return;
    }

    // Parse the userImage base64 data and mimeType
    const userImageMatch = userImage.match(/^data:(image\/[a-zA-Z+-]+);base64,(.+)$/);
    if (!userImageMatch) {
      res.status(400).json({ error: "Fotografija prostora mora biti ispravna base64 data URI slika." });
      return;
    }
    const userMimeType = userImageMatch[1];
    const userBase64Data = userImageMatch[2];

    // Fetch and prepare the style reference image
    const { data: styleBase64Data, mimeType: styleMimeType } = await getStyleImageBase64(styleId);

    // Initialize the Gemini client
    const ai = getGeminiClient();

    // Prepare inputs for Gemini gemini-3.1-flash-image (Nano Banana 2)
    const userImagePart = {
      inlineData: {
        mimeType: userMimeType,
        data: userBase64Data,
      }
    };

    const styleImagePart = {
      inlineData: {
        mimeType: styleMimeType,
        data: styleBase64Data,
      }
    };

    // The required high-quality instruction prompt
    const defaultPrompt = "Using image 1 (the user's room) as the base environment and image 2 (style reference) as the design reference for the staircase, generate a new photorealistic image of the user's room with a newly installed staircase that matches the material, color, shape and overall design style shown in image 2. Match the room's lighting, perspective, wall colors and architecture from image 1. The result must look like a single real, high-quality interior/exterior photo — not a collage, not a cutout, not a composite.";
    
    const finalPromptText = customPrompt ? `${defaultPrompt} Additional requests: ${customPrompt}` : defaultPrompt;

    const textPart = {
      text: finalPromptText,
    };

    // Call gemini-3.1-flash-image
    const response = await ai.models.generateContent({
      model: "gemini-3.1-flash-image",
      contents: {
        parts: [userImagePart, styleImagePart, textPart]
      },
      config: {
        imageConfig: {
          aspectRatio: aspectRatio as any, // "1:1" | "3:4" | "4:3" | "9:16" | "16:9"
        }
      }
    });

    if (!response.candidates || response.candidates.length === 0 || !response.candidates[0].content?.parts) {
      throw new Error("Model nije vratio nikakav sadržaj. Pokušajte ponovno.");
    }

    // Iterate through candidates to find the generated image
    let generatedBase64: string | null = null;
    let modelFeedback: string = "";

    for (const part of response.candidates[0].content.parts) {
      if (part.inlineData?.data) {
        generatedBase64 = part.inlineData.data;
      } else if (part.text) {
        modelFeedback += part.text;
      }
    }

    if (!generatedBase64) {
      throw new Error(modelFeedback || "Model nije uspio generirati vizualizaciju. Molimo provjerite fotografije i prompt.");
    }

    res.json({
      success: true,
      image: `data:image/png;base64,${generatedBase64}`,
      feedback: modelFeedback || undefined
    });

  } catch (error: any) {
    console.error("Generiranje greška:", error);
    const errorMessage = error.message || "";
    const isQuota = errorMessage.includes("RESOURCE_EXHAUSTED") || 
                    errorMessage.includes("quota") || 
                    errorMessage.includes("429") || 
                    (error.status && error.status === "RESOURCE_EXHAUSTED");

    let friendlyError = errorMessage || "Dogodila se neočekivana pogreška prilikom generiranja prikaza stepenica.";
    
    if (!process.env.GEMINI_API_KEY) {
      friendlyError = "GEMINI_API_KEY nije postavljen u postavkama okruženja (Environment Variables) vašeg Netlify projekta. Molimo idite na Netlify nadzornu ploču (Site Configuration > Environment variables) i dodajte ključ GEMINI_API_KEY sa svojim ispravnim API ključem.";
    } else if (isQuota) {
      friendlyError = "Dosegnuto je ograničenje besplatnih upita (Quota/Rate Limit) za Gemini slikovni model na ovom projektu. Molimo pričekajte desetak sekundi ili dodajte vlastiti API ključ u postavkama.";
    } else if (errorMessage.includes("timeout") || errorMessage.includes("ETIMEDOUT") || errorMessage.includes("DEADLINE_EXCEEDED")) {
      friendlyError = "Zahtjev je prekinut zbog isteka vremena (Timeout) na Netlify serverless funkciji. Netlify serverless funkcije imaju ograničenje trajanja od 10 sekundi, a generiranje slika visoke rezolucije ponekad zahtijeva više vremena. Molimo pokušajte ponovno s manjom slikom.";
    }

    res.status(isQuota ? 429 : 500).json({
      error: friendlyError,
      isQuota,
      message: friendlyError
    });
  }
});

// Vite server setup & static assets serving
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    console.log("Starting server in development mode with Vite middleware...");
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    console.log("Starting server in production mode...");
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Stepenice.hr server running on http://localhost:${PORT}`);
  });
}

export { app };

// Only start the listening port if not running in Netlify or serverless environment
if (process.env.NETLIFY !== "true" && process.env.AWS_LAMBDA_FUNCTION_NAME === undefined) {
  startServer();
}
