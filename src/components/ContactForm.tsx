'use client';

import { useState } from 'react';

export default function ContactForm() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');

  const isFormValid = name.trim() && email.trim() && message.trim();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    console.log('Contact form submission:', { name, email, message });
    // Reset form after submission
    setName('');
    setEmail('');
    setMessage('');
    alert('Thank you for your message! We will get back to you soon.');
  };

  return (
    <div className="ui-card mx-auto w-full max-w-2xl border-t-4 border-t-primary p-5 sm:p-8">
      <div className="mb-6">
        <p className="ui-eyebrow text-center">The league office / Contact</p>
        <h2 className="text-3xl font-bold text-center mb-2">
          Contact Us
        </h2>
        <p className="text-center">
          Have a question or want to get in touch? Send us a message!
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <div>
          <label htmlFor="name" className="block text-sm font-medium text-foreground mb-2">
            Name
          </label>
          <input
            id="name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="ui-input"
            placeholder="Your full name"
          />
        </div>

        <div>
          <label htmlFor="email" className="block text-sm font-medium text-foreground mb-2">
            Email
          </label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="ui-input"
            placeholder="Your email address"
          />
        </div>

        <div>
          <label htmlFor="message" className="block text-sm font-medium text-foreground mb-2">
            Message
          </label>
          <textarea
            id="message"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            required
            rows={6}
            className="ui-input resize-y"
            placeholder="Dear Failballers..."
          />
        </div>

        <button
          type="submit"
          disabled={!isFormValid}
          className="ui-button ui-button-primary w-full"
        >
          Submit
        </button>
      </form>
    </div>
  );
}