const cds = require('@sap/cds');
const axios = require("axios");
const { SELECT } = cds.ql;

function normalizeDate(dateStr) {
    if (!dateStr) return null;

    const d = new Date(dateStr);

    if (isNaN(d)) return null;

    return d.toISOString().split("T")[0]; // YYYY-MM-DD
}
module.exports = cds.service.impl(async function () {
    const extSrv = await cds.connect.to("ZINSPECTION_APP_SRV");
    this.on("generateQuery", async (req) => {

        const groq = await cds.connect.to("GROQ_API");
        const question = req.data.question;

        if (!question) {
            return {
                type: "chat",
                message: "No question provided",
                data: ""
            };
        }

        try {



            const response = await groq.send({
                method: "POST",
                path: "/openai/v1/chat/completions",
                data: {
                    model: "openai/gpt-oss-120b",
                    messages: [
                        {
                            role: "system",
                            content: `
                                        Return ONLY valid JSON.

                                        Format:

                                        For metric query:
                                        type: metric_query
                                        fields: field1, field2
                                        startDate: YYYY-MM-DD
                                        endDate: YYYY-MM-DD

                                        For chat:
                                        type: chat
                                        message: text

                                        Date Rules:
                                        - Extract date from user question
                                        - Convert to YYYY-MM-DD format
                                        - If only one date is mentioned → use same value for startDate and endDate
                                        - If no date is mentioned → set startDate and endDate as null

                                        Allowed fields:
                                        TotalInspections, AcceptedCount, RejectedCount, RejectionRate, PrevRejectionRate, RejectionRateDelta, StartDate, EndDate, TopRejectedReason, TopRejectedCarrierLine

                                        Convert your answer into JSON.
                                        `
                        },
                        {
                            role: "user",
                            content: question
                        }
                    ],
                    temperature: 0
                }
            });

            const raw = response.choices[0].message.content.trim();
            console.log("LLM RAW:", raw);


            const match = raw.match(/\{[\s\S]*\}/);

            if (!match) {
                return {
                    type: "chat",
                    message: raw,
                    data: ""
                };
            }

            const parsed = JSON.parse(match[0]);

            // 🔹 Date extraction from LLM
            let startDate = normalizeDate(parsed.startDate);
            let endDate = normalizeDate(parsed.endDate);

            // 🔹 fallback if LLM didn't return date
            if (!startDate || !endDate) {
               const current = new Date( ).toISOString().split('T')[0];
              
               console.log("Current Date",current);
                startDate = current;
                endDate = current;
            }

            // 🔹 convert to OData format
            const start = startDate + "T00:00:00";
            const end = endDate + "T00:00:00";
            console.log("start",start);
            console.log("end",end);

            console.log("DATES >>>", start, end);
            console.log("parsed", parsed)
            if (parsed.type !== "metric_query") {
                return {
                    type: "chat",
                    message: parsed.message,
                    data: ""
                };
            }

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

            let fields = parsed.fields;

            // normalize
            if (typeof fields === "string") {
                fields = [fields];
            }

            if (!Array.isArray(fields)) {
                fields = [];
            }

            const safeFields = fields.filter(f => ALLOWED_FIELDS.includes(f));

            if (!safeFields.length) {
                return {
                    type: "chat",
                    message: "No valid inspection metrics detected.",
                    data: ""
                };
            }

            const result = await extSrv.run(
                SELECT.from(extSrv.entities.InspectionSummarySet)
                    .columns(safeFields)
                    .where({
                        StartDate: start,
                        EndDate: end
                    })
            );

            const summaryResponse = await groq.send({
                method: "POST",
                path: "/openai/v1/chat/completions",
                data: {
                    model: "openai/gpt-oss-120b",
                    messages: [
                        {
                            role: "system",
                            content: "Summarize inspection data in business sentence. Do not invent numbers."
                        },
                        {
                            role: "user",
                            content: `Data:\n${JSON.stringify(result[0], null, 2)}`
                        }
                    ],
                    temperature: 0
                }
            });

            const summaryText = summaryResponse.choices[0].message.content.trim();

            return {
                type: "metric_query",
                message: summaryText,
                data: JSON.stringify(result) // ✅ FIXED
            };

        } catch (error) {
            console.error("ERROR >>>", error);

            return {
                type: "chat",
                message: "Something went wrong",
                data: ""
            };
        }
    });

});
