const cds = require('@sap/cds');
const axios = require("axios");
const { SELECT } = cds.ql;

module.exports = cds.service.impl(async function () {

    // Connect external OData
    const extSrv = await cds.connect.to("ZINSPECTION_APP_SRV");
    const { DefectCode } = this.entities;




    // Proxy READ to backend
    this.on("READ", DefectCode, (req) => {
        return extSrv.run(req.query);
    });

    this.on("testGroq", async (req) => {

    const groq = await cds.connect.to("GROQ_API");

    const question = req.data.question;

    if (!question) {
        return "No question provided";
    }

    const response = await groq.send({
        method: "POST",
        path: "/openai/v1/chat/completions",
        data: {
            model: "openai/gpt-oss-120b", 
            messages: [
                {
                    role: "system",
                    content: "You are an inspection analytics assistant.",
                },
                {
                    role: "user",
                    content: question
                }
            ],
            temperature: 0
        }
        

    });
    
    return response.choices[0].message.content;
});

    this.on("generateQuery", async (req) => {
        try {
            const question = req.data.question;
            if (!question) return [];

            // Hardcoded date range
            const start = "2025-11-07T00:00:00";
            const end = "2025-11-30T00:00:00";

            // Call LLM
            const llmResponse = await axios.post(
                "https://chanell-hyperopic-shirly.ngrok-free.dev/api/generate",
                {
                    model: "mistral",
                    system: "You are an inspection analytics assistant.\n\nYour job is to classify the user's request and respond ONLY with valid JSON.\n\nIf the user is asking about inspection metrics, respond EXACTLY in this format:\n{\n  \"type\": \"metric_query\",\n  \"fields\": [\"field1\", \"field2\"]\n}\n\nIf the user is NOT asking about inspection metrics, respond EXACTLY in this format:\n{\n  \"type\": \"chat\",\n  \"message\": \"your plain text response here\"\n}\n\nValid metric fields:\nTotalInspections\nAcceptedCount\nRejectedCount\nRejectionRate\nPrevRejectionRate\nRejectionRateDelta\nStartDate\nEndDate\nTopRejectedReason\nTopRejectedCarrierLine\n\nAdditional Selection Rules:\n- If the user specifically asks for top rejected reasons, include ONLY: TopRejectedReason.\n- If the user specifically asks for top rejected carrier lines, include ONLY: TopRejectedCarrierLine.\n- If the user asks for counts or rates, include ONLY the relevant numeric fields.\n\nRules:\n- Use ONLY the valid metric field names listed above.\n- Do NOT invent new fields.\n- Do NOT include explanations outside the JSON.\n- Do NOT mix formats.\n- Always return valid JSON.",
                    prompt: question,
                    stream: false,
                    options: { temperature: 0 }
                },
                {
                    headers: {
                        "Content-Type": "application/json",
                        "ngrok-skip-browser-warning": "true"
                    }
                }
            );
            // console.log(llmResponse.data.response)
            const raw = llmResponse.data.response.trim();
            console.log("LLM RAW:", raw);

            // Direct parse 
            const parsed = JSON.parse(raw);

            // If chat it will return chat message only
            if (parsed.type !== "metric_query") {
                return {
                    type: "chat",
                    message: parsed.message
                };
            }

            // Safety whitelist
            const ALLOWED_FIELDS = [
                "AcceptedCount",
                "RejectedCount",
                "TotalInspections",
                "RejectionRate",
                "PrevRejectionRate",
                "RejectionRateDelta",
                "StartDate",
                "EndDate",
                "TopRejectedReason",
                "TopRejectedCarrierLine"

            ];

            const safeFields = (parsed.fields || [])
                .filter(f => {
                    console.log(ALLOWED_FIELDS.includes(f));
                    return ALLOWED_FIELDS.includes(f)
                });

            if (!safeFields.length) {
                return {
                    type: "chat",
                    message: "No valid inspection metrics detected."
                };
            }

            console.log("SAFE FIELDS:", safeFields);

            // Build OData query via CDS
            const result = await extSrv.run(
                SELECT.from(extSrv.entities.InspectionSummarySet)
                    .columns(safeFields)
                    .where({
                        StartDate: start,
                        EndDate: end
                    })
            );

            const summaryResponse = await axios.post(
                "https://chanell-hyperopic-shirly.ngrok-free.dev/api/generate",
                {
                    model: "mistral",
                    system: "You are an inspection analytics summarizer. Summarize the provided inspection data clearly and professionally. Do not invent numbers. Use the incoming data whether its a number or string and if its a string talk about that little bit and this is about the carrier inspection so the user will reject some carrier that records we are strong in the backend sap so we are pulling and showing that to the cleint who ever asking and this information is all about the carrier not the product inside that",
                    prompt: `Here is the inspection data:\n${JSON.stringify(result[0], null, 2)}\n\nGenerate a short summary.`,
                    stream: false,
                    options: { temperature: 0 }
                },
                {
                    headers: {
                        "Content-Type": "application/json",
                        "ngrok-skip-browser-warning": "true"
                    }
                }
            );

            const summaryText = summaryResponse.data.response.trim();

            return {
                type: "metric_query",
                message: summaryText,
                data: JSON.stringify(result)
            };

        } catch (error) {
            console.error("ERROR >>>", error);
            return {
                type: "chat",
                message: "Something went wrong while processing your request."
            };
        }
    });


    // LLM Action
    this.on("generateQuerydemo", async (req) => {

        try {

            const response = await axios.post(
                "https://chanell-hyperopic-shirly.ngrok-free.dev/api/generate",
                {
                    model: "tinyllama",
                    prompt: req.data.question,
                    stream: false
                },
                {
                    headers: {
                        "User-Agent": "Mozilla/5.0",
                        "ngrok-skip-browser-warning": "true",
                        "Content-Type": "application/json"
                    }
                }
            );

            // Return only model response text
            return response.data.response;

        } catch (error) {

            console.error("LLM Error:", error.response?.data || error.message);

            return "LLM call failed";
        }
    });

});
