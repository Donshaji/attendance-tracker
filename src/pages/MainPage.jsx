import React, { useEffect, useRef, useState } from "react";
import localEmployees from "../testdb/employee.json";
import { getFirebase, isFirebaseConfigured } from "../lib/firebase";

function MainPage({ onNavigate }) {
  const [dateTime, setDateTime] = useState(new Date());
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [nfcStatus, setNfcStatus] = useState("Checking NFC...");
  const keyboardBuffer = useRef("");
  const keyboardTimer = useRef(null);
  const displayTimer = useRef(null);
  const lookupInProgress = useRef(false);

  useEffect(() => {
    const timer = setInterval(() => setDateTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const showResult = (nextResult) => {
    if (displayTimer.current) clearTimeout(displayTimer.current);
    setResult(nextResult);
    let displaySeconds = 6
    try {
      displaySeconds = Number(JSON.parse(localStorage.getItem('cyblogger-settings'))?.displaySeconds) || 6
    } catch {
      displaySeconds = 6
    }
    displayTimer.current = setTimeout(() => setResult(null), displaySeconds * 1000);
  };

  const recordAttendance = (employee, source = "Card/NFC") => {
    try {
      const stored = JSON.parse(localStorage.getItem("cyblogger-attendance") || "[]")
      const record = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        employeeId: employee.id,
        name: employee.name,
        department: employee.department || "",
        type: "Entry",
        timestamp: new Date().toISOString(),
        source,
      }
      localStorage.setItem(
        "cyblogger-attendance",
        JSON.stringify([record, ...stored].slice(0, 500)),
      )
    } catch {
      // Attendance preview remains available even if browser storage is disabled.
    }
  };

  const findEmployee = async (scanValue) => {
    if (lookupInProgress.current) return;
    const identifier = scanValue.trim().replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
    if (!identifier) return;

    lookupInProgress.current = true;
    setLoading(true);

    try {
      if (isFirebaseConfigured) {
        const { db } = await getFirebase();
        const { collection, doc, getDoc, getDocs, limit, query, where } =
          await import("firebase/firestore");

        let employee = null;
        let employeeId = null;

        const cardQuery = query(
          collection(db, "employees"),
          where("cardUid", "==", identifier),
          limit(1),
        );
        const cardSnapshot = await getDocs(cardQuery);

        if (!cardSnapshot.empty) {
          employeeId = cardSnapshot.docs[0].id;
          employee = cardSnapshot.docs[0].data();
        } else {
          const directSnapshot = await getDoc(doc(db, "employees", identifier));
          if (directSnapshot.exists()) {
            employeeId = directSnapshot.id;
            employee = directSnapshot.data();
          }
        }

        if (employee) {
          recordAttendance({
            id: employeeId,
            name: employee.name,
            department: employee.department,
          }, "Firebase/NFC")
          showResult({
            type: "success",
            employee: {
              id: employeeId,
              name: employee.name ?? "Unknown employee",
              department: employee.department ?? "Not assigned",
              active: employee.active !== false,
            },
          });
        } else {
          showResult({ type: "error", message: `Card or ID "${identifier}" was not found.` });
        }
      } else {
        let employees = localEmployees
        try {
          employees = JSON.parse(localStorage.getItem('cyblogger-employees')) || localEmployees
        } catch {
          employees = localEmployees
        }
        const employee = employees.find(
          (item) =>
            item.id.toUpperCase() === identifier ||
            item.cardUid?.replace(/[^a-zA-Z0-9]/g, "").toUpperCase() === identifier,
        );

        if (employee) {
          recordAttendance(employee, "Local scan")
          showResult({ type: "success", employee })
        }
        else showResult({ type: "error", message: `Card or ID "${identifier}" was not found in test data.` });
      }
    } catch (error) {
      showResult({
        type: "error",
        message: error instanceof Error ? error.message : "Could not look up the employee.",
      });
    } finally {
      setLoading(false);
      lookupInProgress.current = false;
    }
  };

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        const scanValue = keyboardBuffer.current;
        keyboardBuffer.current = "";
        if (keyboardTimer.current) clearTimeout(keyboardTimer.current);
        findEmployee(scanValue);
        return;
      }

      if (event.key.length === 1) {
        keyboardBuffer.current += event.key;
        if (keyboardTimer.current) clearTimeout(keyboardTimer.current);
        keyboardTimer.current = setTimeout(() => {
          const scanValue = keyboardBuffer.current;
          keyboardBuffer.current = "";
          findEmployee(scanValue);
        }, 120);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (keyboardTimer.current) clearTimeout(keyboardTimer.current);
      if (displayTimer.current) clearTimeout(displayTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!("NDEFReader" in window)) {
      setNfcStatus("NFC not available");
      return;
    }

    const startNfc = async () => {
      try {
        const reader = new window.NDEFReader();
        await reader.scan();
        reader.addEventListener("reading", ({ serialNumber, message }) => {
          if (serialNumber) {
            findEmployee(serialNumber);
            return;
          }
          const record = message?.records?.[0];
          if (record?.recordType === "text") {
            record.data
              .arrayBuffer()
              .then((buffer) => {
                const text = new TextDecoder().decode(buffer).replace(/^[\x01-\x03]/, "");
                findEmployee(text);
              })
              .catch(() => {});
          }
        });
        setNfcStatus("NFC ready");
      } catch {
        setNfcStatus("NFC needs browser permission");
      }
    };

    if (window.isSecureContext) startNfc();
    else setNfcStatus("NFC requires HTTPS");
  }, []);

  return (
    <div className="kiosk-page">
      <nav className="kiosk-nav" aria-label="CybLogger navigation">
        <button onClick={() => onNavigate('kiosk')}>Kiosk</button>
        <button onClick={() => onNavigate('admin')}>Admin</button>
        <button onClick={() => onNavigate('manager')}>Manager</button>
      </nav>
      <div className="kiosk-card">
        <h1>CybLogger</h1>
        <p className="kiosk-time">
          {dateTime.toLocaleDateString()} {dateTime.toLocaleTimeString()}
        </p>

        {!result ? (
          <div className="scan-ready">
            <div className="scan-icon" aria-hidden="true">ID</div>
            <p className="scan-title">
              {loading ? "Checking..." : "Scan fingerprint or tap NFC"}
            </p>
            <p className="nfc-status">{nfcStatus}</p>
          </div>
        ) : (
          <div className="scan-result" role="status">
            {result.type === "success" ? (
              <div className="employee-result success">
                <p className="employee-name">{result.employee.name}</p>
                <p className="employee-department">{result.employee.department}</p>
                <p className="employee-meta">
                  ID: {result.employee.id} | {result.employee.active ? "Active" : "Inactive"}
                </p>
              </div>
            ) : (
              <p className="employee-result error">
                {result.message}
              </p>
            )}
          </div>
        )}

        <p className="kiosk-source">
          Data source: {isFirebaseConfigured ? "Firebase" : "Local test JSON"}
        </p>
      </div>
    </div>
  );
}

export default MainPage;
