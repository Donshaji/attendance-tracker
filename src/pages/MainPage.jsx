import React, { useState, useEffect } from "react";

function MainPage() {
  const [text, setText] = useState("");
  const [dateTime, setDateTime] = useState(new Date());

  // Update date and time every second
  useEffect(() => {
    const timer = setInterval(() => setDateTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="flex items-center justify-center min-h-screen bg-gray-100">
      <div className="bg-white rounded-2xl shadow-lg p-8 w-96 text-center">
        
        {/* Date & Time */}
        <p className="text-lg font-medium text-gray-700 mb-4">
          {dateTime.toLocaleDateString()} {dateTime.toLocaleTimeString()}
        </p>

        {/* Text Input */}
        <input
          type="text"
          placeholder="Enter Id..."
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="w-full p-3 border rounded-xl text-center text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-400"
        />

        {/* Display Entered Text */}
      </div>
    </div>
  );
}

export default MainPage;
